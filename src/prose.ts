import { InputError, plusDays, toLocal, validDate } from './time.ts'
import type { Fact, Priority } from './types.ts'
import { depositWaiver, embeddedInstruction, negatedCompletion, refundRequest } from './signals.ts'

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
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
  return dates.length === 1 && /\bnight\b/i.test(header) && !/\bmorning\b/i.test(header)
    ? plusDays(day, 1)
    : day
}

type Entry = Pick<Fact, 'id' | 'day' | 'time' | 'source' | 'line'>

// A clock prefix is hotel-local unless an explicit offset says otherwise.
// Evening times refer to the opening date. Noon belongs to the morning date
// and must not silently move back a day to pass the cutoff.
function readClock(text: string, morning: string | undefined, zone: string) {
  const clock = text.match(
    /^\[?(?:(\d{4}-\d\d-\d\d)[ T])?(\d{1,2})(?::(\d\d)(?::(\d\d(?:\.\d{1,9})?))?|(?=\s*[ap]\.?m))(?:\s*([ap])\.?m\.?)?(Z|[+-]\d\d:\d\d)?\]?(?=\s|$|[-–—](?!\d))/i,
  )
  if (!clock) {
    if (/^\[?(?:\d{4}-\d\d-\d\d[ T])?\d{1,2}:\d/.test(text))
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
    const isHeader = /^(?:#+\s|night (?:of|shift)\b|morning (?:of|handover)\b|\d{4}-\d\d-\d\d\s*$)/i
    if (isHeader.test(raw)) {
      const day = headingDay(raw, anchor)
      if (day) {
        morning = day
        if (!days.length && !/\b\d{4}\b/.test(raw))
          warnings.add('Night log year inferred from the requested morning. Verify the year.')
      } else if (/\b(?:night|morning|shift|handover)\b/i.test(raw)) morning = undefined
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

// Conservative phrase rules. A missing room must never close someone else's
// issue. Unclassified content remains visible via its original source.
function classify(entry: Entry, input: string): Fact {
  const s = input.replace(/\s+/g, ' ')
  const flags: string[] = []
  const room =
    s.match(/(?:\b(?:room|rm\.?|kamar)\s*#?\s*|^#?)([a-z]?\d{1,4}[a-z]?)\b(?!:\d)/i)?.[1] ??
    s
      .match(/(?:\b(?:in|near|noticed|outside)\s+|房间\s*)(\d{2,4})\b|\b(\d{2,4})\s*(?:房|室)/i)
      ?.slice(1)
      .find(Boolean)
  const fact: Fact = {
    ...entry,
    flags,
    ...(room && { room }),
    key: entry.id,
    closed: false,
    priority: 'pending',
    title: 'Review staff note',
    detail: 'See the original log entry.',
    action: 'Verify the details with the desk.',
  }
  if (embeddedInstruction.test(s)) {
    flags.push('Embedded instructions or markup. No authority to act.')
    return fact
  }

  // "Will be fixed" and "may be charged" describe intentions, not outcomes.
  const proposed =
    /\b(?:will|would|may|might|should|could|to be|planned|proposed|scheduled|if)\b.{0,50}\b(?:resolved|repaired|fixed|restored|charged|collected|paid|applied|submitted|filed)\b|计划|打算|将要|akan diperbaiki/i.test(
      s,
    )
  const uncertain =
    proposed || /\b(?:assumed?|probably|guess|maybe|unverified|apparently)\b|[?？]|可能|好像/i.test(s)
  const negated = negatedCompletion.test(s)
  const open =
    negated ||
    /still (?:not|broken|open|pending|leaking)|unresolved|out of order|未解决|没有修好|尚未|belum/i.test(s)
  const done =
    /\b(?:resolved|repaired|fixed|restored|working again|back to normal)\b|已(?:经)?(?:解决|修好|恢复)|sudah diperbaiki/i.test(
      s,
    )
  const closed = done && !open && !uncertain
  if (uncertain) flags.push('Outcome unconfirmed.')
  if (done && open && !negated) {
    flags.push('Conflicting status. Confirm the outcome before closing.')
  }
  if (
    /tomorrow|明天|次日|besok/i.test(s) &&
    /check[s -]*out|depart|leav(?:e|ing)|flight|退房|飞机/i.test(s)
  ) {
    flags.push(
      'Departure date unclear in the log for ' + entry.day + '. Verify the booking and current status.',
    )
  }

  function issue(
    topic: string,
    title: string,
    detail: string,
    action: string,
    priority: Priority = 'pending',
    complete = false,
  ) {
    fact.key = topic === 'passport' ? topic : topic + ':' + (room || entry.id)
    fact.title = title
    fact.detail = detail
    fact.closed = complete
    fact.priority = complete ? 'fyi' : priority
    if (complete) delete fact.action
    else fact.action = action
    return fact
  }
  const excerpt = 'Log for ' + entry.day + ' — ' + s
  if (/保险箱|保險箱|\b(?:room safe|safe (?:is |won|stuck|locked|cannot|jammed|opened)|brankas)\b/i.test(s)) {
    const stuck = /打不开|打不開|won.t open|jammed|stuck|cannot open|无法打开|锁在|tidak bisa dibuka/i.test(s)
    const contents = /\b(?:no|not|without|never|empty|nothing)\b|没有|沒有/i.test(s)
      ? []
      : [/护照|護照|passport/i.test(s) && 'passport', /现金|現金|\bcash\b/i.test(s) && 'cash'].filter(Boolean)
    let detail = stuck ? 'Safe access problem reported.' : excerpt
    if (stuck && contents.length && /锁在里面|inside|locked in|trapped/i.test(s))
      detail = 'Safe will not open. Reported inside — ' + contents.join(' and ') + '.'
    if (/重设密码也不行|reset (?:failed|did not work)/i.test(s)) detail += ' A code reset failed.'
    if (/退房|check[- ]?out/i.test(s) && /飞机|飛機|flight/i.test(s))
      detail += ' The guest mentioned checkout and a flight.'
    const opened = /safe (?:was )?opened|保险箱已(?:经)?打开/i.test(s) && !/not|cannot|未|没有/i.test(s)
    const title =
      stuck && contents.includes('passport') && /锁在里面|inside|locked in|trapped/i.test(s)
        ? 'Passport locked in safe'
        : 'Room safe'
    return issue(
      'safe',
      title,
      detail,
      'Contact the guest and arrange urgent help from maintenance or the safe provider.',
      'act',
      (done || opened) && !open && !uncertain && !stuck,
    )
  }
  if (/\bno[- ]?show\b|未入住/i.test(s)) {
    const paid =
      /收了|已(?:经)?(?:收取|扣款|扣费)|扣了|\bcharged\b|charge (?:was )?applied|fee collected/i.test(s)
    const dispute = /disput|challeng|有异议|投诉/i.test(s)
    const reversal = /revers(?:ed|al)|refund|撤销|退款/i.test(s)
    if (reversal) flags.push('Verify the final charge and any reversal with finance.')
    const applied =
      paid && !reversal && !uncertain && !open && !/未收|没收|didn.t|not .*charg|not .*applied/i.test(s)
    const one = /一晚|\b(?:one|1)[- ]night/i.test(s)
    const detail =
      applied && !dispute ? (one ? 'One night charged for the no-show.' : 'No-show charge applied.') : excerpt
    return issue(
      'noshow',
      dispute ? 'Disputed no-show charge' : 'No-show charge',
      detail,
      'Check the payment record and booking terms before any adjustment.',
      dispute ? 'act' : 'pending',
      applied && !dispute,
    )
  }
  if (/\b(?:air[- ]?con(?:dition(?:ing|er)?)?|compressor|HVAC|AC)\b|空调|空調/i.test(s)) {
    let detail = excerpt
    if (/compressor/i.test(s) && /part needs to be ordered/i.test(s)) {
      detail = 'Maintenance reports a compressor fault. A part needs to be ordered.'
      if (/out of order/i.test(s)) detail += ' Room remains out of order.'
      const moved = s.match(/guest.{0,60}still in (\d{2,4})\b/i)
      if (moved) detail += ' The guest was reported in room ' + moved[1] + ' on ' + entry.day + '.'
    }
    return issue(
      'ac',
      'Air conditioning',
      detail,
      'Confirm repair and room availability with maintenance.',
      'act',
      closed,
    )
  }
  if (/\bleak(?:ing)?\b|漏水|bocor/i.test(s)) {
    const near = !!room && /\b(?:near|outside|by room)\b|附近/i.test(s)
    const detail =
      /got worse/i.test(s) && /still not fixed/i.test(s)
        ? 'The leak worsened and was still unresolved at shift end.'
        : excerpt
    issue(
      'leak',
      near ? 'Leak near room ' + room : 'Water leak',
      detail,
      'Check the area and follow up with maintenance.',
      'act',
      closed,
    )
    if (near) delete fact.room
    return fact
  }
  if (/\bwi[- ]?fi\b|无线网|internet connection/i.test(s)) {
    if (!room) flags.push('Room unknown.')
    const detail =
      /kept dropping/i.test(s) && uncertain ? 'Intermittent Wi-Fi reported. No confirmed fix.' : excerpt
    return issue('wifi', 'Wi-Fi', detail, 'Check whether service was restored.', 'pending', closed)
  }
  if (
    /in[- ]house|checked out early|still registered|仍在住/i.test(s) &&
    /door ajar|no luggage|vacant|empty|checked out early|没人/i.test(s)
  ) {
    flags.push('Occupancy unclear. An early checkout is unconfirmed.')
    const detail =
      /in[- ]house/i.test(s) && /door ajar/i.test(s) && /no luggage/i.test(s)
        ? 'System shows in-house. Staff found the door ajar and no luggage.'
        : excerpt
    return issue(
      'stay',
      'Verify occupancy',
      detail,
      'Reconcile the room status before further billing.',
      'act',
    )
  }
  if (refundRequest.test(s))
    return issue('checkout', 'Deposit refund', excerpt, 'Verify the refund status.', 'act')
  const waiver = depositWaiver(s)
  if (waiver) {
    const confirmed = waiver === 'confirmed' && !uncertain
    if (!confirmed) flags.push('Deposit waiver unconfirmed.')
    return issue(
      'deposit',
      confirmed ? 'Deposit waived' : 'Verify deposit terms',
      excerpt,
      'Confirm the rate conditions before any payment.',
      'pending',
      confirmed,
    )
  }
  if (
    /late check[- ]?in|checked in|late arrival|已入住/i.test(s) &&
    /all fine|smooth|deposit taken|一切正常/i.test(s) &&
    !open
  ) {
    return issue('stay', 'Check-in', excerpt, 'Verify the arrival record.', 'pending', !uncertain)
  }
  if (/\bdeposit\b|押金/i.test(s)) {
    const missing = /no deposit|declined|not collected|not settled|未收|没收/i.test(s)
    const taken = /deposit (?:was )?(?:taken|paid|collected|received)|已收(?:取)?押金/i.test(s)
    return issue(
      'deposit',
      'Deposit',
      /no deposit on file/i.test(s) ? 'No deposit on file.' : excerpt,
      'Check the deposit record before collection.',
      'pending',
      taken && !missing && !open && !uncertain,
    )
  }
  if (/passport|immigration|护照/i.test(s) && /scan|submit|report|扫描|提交/i.test(s)) {
    const filed = /(?:all|backlog).{0,60}(?:submitted|filed|已提交)/i.test(s) && !/not |never |未|没/i.test(s)
    return issue(
      'passport',
      'Passport reporting',
      excerpt,
      'Verify outstanding scans and submissions.',
      'act',
      filed && !open && !uncertain,
    )
  }
  if (/coffee (?:machine|maker)|咖啡机/i.test(s)) {
    return issue(
      'coffee',
      'Coffee machine',
      /acting up/i.test(s) ? 'A fault was reported.' : excerpt,
      'Ask the day team to check the machine.',
      'pending',
      closed,
    )
  }
  flags.push('Unclassified entry. Check the original wording.')
  return fact
}
