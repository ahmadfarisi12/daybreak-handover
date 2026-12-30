import { plusDays, toLocal, validDate } from '../domain/clock.ts'
import { InputError, type Fact } from '../domain/model.ts'
import { classify } from './notes.ts'
import { normalizeNumbers } from './language.ts'

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
// Only interpret shift labels in headings. The same words in a staff note
// must not reset the shift. Thai and East Asian labels can touch the date.
const nightLabel =
  /(?<!\p{L})(?:night|nuit(?: du)?|noche(?: del?)?|malam|đêm(?: ngày)?)(?!\p{L})|คืนวันที่|กะกลางคืน|夜班|夜勤|야간(?: 근무)?|밤/iu
const morningLabel =
  /(?<!\p{L})(?:morning|matin(?: du)?|mañana(?: del?)?|pagi|sáng(?: ngày)?)(?!\p{L})|เช้าวันที่|กะเช้า|早班|早上|早晨|朝|아침|오전/iu

function isHeader(line: string) {
  if (/^(?:#+\s|night (?:of|shift)\b|morning (?:of|handover)\b|\d{4}-\d\d-\d\d\s*$)/i.test(line)) return true
  const label = line.match(nightLabel) ?? line.match(morningLabel)
  return label?.index === 0 && /^\s*[:：]?\s*(?:\d{4}-\d\d-\d\d|$)/.test(line.slice(label[0].length))
}

// Use the end of a dated shift, not a clock time invented for a paragraph.
function headingDay(header: string, anchor: string): string | undefined {
  const normal = header.replace(
    /\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi,
    (all, word: string, day: string) =>
      months.includes(word.slice(0, 3).toLowerCase()) ? day + ' ' + word : all,
  )
  const dates = [
    ...normal.matchAll(
      /\b(\d{4}-\d{1,2}-\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:,?\s+(\d{4}))?/gi,
    ),
  ]
  const last = dates.at(-1)
  if (!last) return
  if (dates.some((d) => d[1] && !validDate(d[1]))) throw new InputError('Invalid night log date')
  let day = last[1]
  if (!day) {
    const month = months.indexOf(last[3].toLowerCase()) + 1
    const year = Number(last[4] || anchor.slice(0, 4))
    const suffix = '-' + String(month).padStart(2, '0') + '-' + last[2].padStart(2, '0')
    // Handles e.g. a December log in a feed ending on 1 January.
    const distance = (y: number) => Math.abs(Date.parse(y + suffix) - Date.parse(anchor))
    const years = last[4] ? [year] : [year, year - 1, year + 1]
    day = years.sort((a, b) => distance(a) - distance(b))[0] + suffix
  }
  if (!validDate(day)) throw new InputError('Invalid night log date')
  return dates.length === 1 && nightLabel.test(header) && !morningLabel.test(header) ? plusDays(day, 1) : day
}

// A clock prefix is hotel-local unless an explicit offset says otherwise.
// Evening times refer to the opening date. Noon belongs to the morning date
// and must not silently move back a day to pass the cutoff.
function readClock(text: string, morning: string | undefined, zone: string) {
  // Numeric normalization is length-preserving. Slice the original below
  // so the description and source evidence retain their exact spelling.
  const numeric = normalizeNumbers(text)
  const clock = numeric.match(
    /^\[?(?:(\d{4}-\d\d-\d\d)[ T])?(\d{1,2})(?::(\d\d)(?::(\d\d(?:\.\d{1,9})?))?|(?=\s*[ap]\.?m))(?:\s*([ap])\.?m\.?)?(Z|[+-]\d\d:\d\d)?\]?(?=\s|$|[-–—](?!\d))/i,
  )
  if (!clock) {
    if (/^\[?(?:\d{4}-\d\d-\d\d[ T])?\d{1,2}:\d/.test(numeric))
      throw new InputError('Invalid night log timestamp')
    return { day: morning, body: text }
  }
  const [prefix, date, hh, mm = '00', ss = '00', meridiem, offset] = clock
  let hour = Number(hh)
  if (meridiem) {
    if (hour < 1 || hour > 12) throw new InputError('Invalid 12-hour clock in night log')
    hour = (hour % 12) + (meridiem.toLowerCase() === 'p' ? 12 : 0)
  }
  const day = date || (morning && hour >= 18 ? plusDays(morning, -1) : morning)
  if (!day) return { day, body: text }
  const stamp =
    day + 'T' + String(hour).padStart(2, '0') + ':' + mm + ':' + ss + (offset?.toUpperCase() ?? zone)
  const local = toLocal(stamp, zone)
  return {
    day: local.slice(0, 10),
    time: local.slice(11).replace(/\.000$/, ''),
    body: text.slice(prefix.length).trim(),
  }
}

export function parseProse(proseText: string, morningDate: string, eventDays: string[], zone = 'Z') {
  const facts: Fact[] = []
  const warnings = new Set<string>()
  const days = [...eventDays].sort()
  const anchor = days[Math.floor(days.length / 2)] || morningDate
  const lines = proseText.split('\n')
  let morning: string | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1
    let raw = lines[i].trim()
    if (!raw || /^(?:-{3,}|={3,})$/.test(raw)) continue
    const header = normalizeNumbers(raw).normalize('NFC')
    if (isHeader(header)) {
      const day = headingDay(header, anchor)
      if (day) {
        morning = day
        if (!days.length && !/\b\d{4}\b/.test(header))
          warnings.add('Night log year inferred from the requested morning. Verify the year.')
      } else if (
        nightLabel.test(header) ||
        morningLabel.test(header) ||
        /\b(?:shift|handover)\b/i.test(header)
      ) {
        morning = undefined
      }
      continue
    }
    if (
      (!morning && raw.startsWith('>')) ||
      /^(?:hi all,\s*covering tonight|(?:a )?few things to pass on:\s*$)/i.test(raw)
    )
      continue

    const bullet = /^(?:[-*+•]|\d+[.)])\s+/
    // Preserve the original line endings and indentation inside wrapped notes.
    if (bullet.test(raw)) {
      const start = i
      while (lines[i + 1]?.trim() && !bullet.test(lines[i + 1].trim()) && /^\s/.test(lines[i + 1])) i++
      raw = lines
        .slice(start, i + 1)
        .join('\n')
        .trim()
    }
    const { day, time, body } = readClock(raw.replace(bullet, ''), morning, zone)
    if (!day) {
      warnings.add(
        'Undated night log entries excluded. Verify the shift date before relying on this handover.',
      )
      continue
    }
    const entry = { id: 'prose:' + line, source: raw, line, day, ...(time && { time }) }
    facts.push(classify(entry, body))
  }
  return { facts, warnings: [...warnings] }
}
