import { eventFact } from './events.ts'
import { parseProse } from './prose.ts'
import { InputError, plusDays, toLocal, type Feed } from './time.ts'
import type { DeskEvent, Fact, Priority } from './types.ts'

type Observation = { fact: Fact; local: string; event?: DeskEvent }
type State = 'still_open' | 'newly_resolved' | 'new_tonight' | 'resolved_earlier'
const urgency: Record<Priority, number> = { act: 0, pending: 1, fyi: 2 }
const order = ['safe', 'passport', 'checkout', 'deposit', 'damage', 'stay', 'noshow', 'leak', 'ac']

function weight(key: string) {
  const i = order.indexOf(key.split(':')[0])
  return i < 0 ? order.length : i
}

function evidence({ fact: f, local, event }: Observation) {
  return event
    ? {
        text: f.source,
        kind: 'event',
        local,
        timestamp: event.timestamp,
        room: event.room,
        guest: event.guest,
        status: event.status,
        type: event.type,
      }
    : { text: f.source, kind: 'prose', local, line: f.line, hasTime: Boolean(f.time) }
}

// A dated scan backlog is not evidence of the check-in time. Use a matching
// check-in only when the log actually supplies the reporting rule.
function reporting(thread: Observation[], arrivals: Map<string, Observation[]>, end: string) {
  const latest = thread.at(-1)!.fact
  const rooms = new Map<string, string>()
  for (const { fact, local } of thread) {
    if (fact.room && !rooms.has(fact.room)) rooms.set(fact.room, local)
    for (const list of fact.source.matchAll(/\brooms?\s+([\d,\s]+(?:and\s+\d+)?)/gi)) {
      for (const room of list[1].match(/\d+/g) ?? []) if (!rooms.has(room)) rooms.set(room, local)
    }
  }
  const extra: Observation[] = []
  const flags: string[] = []
  const notes: string[] = []
  let overdue = false
  const rule = latest.source.match(/deadline\s+is\s+(\d{1,3})\s+hours?\s+from\s+check[- ]?in/i)
  if (rule) {
    const unknown: string[] = []
    for (const [room, firstMention] of rooms) {
      const candidates = (arrivals.get(room) ?? []).filter((a) => a.local <= firstMention)
      if (candidates.length !== 1) {
        unknown.push(room)
        continue
      }
      const entry = candidates[0]
      extra.push(entry)
      const due = new Date(Date.parse(entry.local + 'Z') + Number(rule[1]) * 3600000).toISOString()
      if (due.slice(0, 23) < end) {
        overdue = true
        flags.push(
          'Room ' +
            room +
            ' appears overdue using the logged check-in. Verify the stay and submission record.',
        )
        notes.push(
          'Room ' +
            room +
            ' · ' +
            rule[1] +
            'h from the logged arrival gives ' +
            due.slice(0, 16).replace('T', ' ') +
            ' local.',
        )
      }
    }
    if (unknown.length)
      flags.push(
        'Check-in times not confirmed for ' + unknown.join(', ') + '. Verify deadlines individually.',
      )
  }
  const detail =
    !rule && thread.length > 1 && rooms.size
      ? 'Passport follow-up recorded for rooms ' + [...rooms.keys()].join(', ') + '. ' + latest.detail
      : latest.detail
  return { detail: [detail, ...notes].join(' '), flags, extra, overdue }
}

// Count changes in status, not repeated confirmations. A new open period
// starts only after a real closure or the first report of a problem.
function lifecycle(thread: Observation[], start: string) {
  let opened: Observation | undefined
  let resolved: Observation | undefined
  let reopened = false
  for (const row of thread) {
    if (row.fact.closed) {
      if (opened) resolved ??= row
    } else if (!opened || resolved) {
      reopened = Boolean(resolved)
      opened = row
      resolved = undefined
    }
  }
  const last = thread.at(-1)!
  if (!opened && last.local < start) return // omit old routine records
  let state: State = 'new_tonight'
  if (resolved) state = resolved.local >= start ? 'newly_resolved' : 'resolved_earlier'
  else if (opened && opened.local < start) state = 'still_open'
  return { state, reopened: reopened && !resolved, since: (opened ?? last).fact.day }
}

function summarise(thread: Observation[], start: string, end: string, arrivals: Map<string, Observation[]>) {
  const period = lifecycle(thread, start)
  if (!period) return
  const last = thread.at(-1)!
  const f = last.fact

  const refs = thread.map((t) => t.fact.id)
  let detail = f.detail
  let action = f.action
  const flags = [...f.flags]
  let extra: Observation[] = []
  if (f.key === 'passport' && !f.closed) {
    const report = reporting(thread, arrivals, end)
    detail = report.detail
    if (report.overdue) action = 'Check overdue reporting first. Verify and submit outstanding passports.'
    flags.push(...report.flags)
    extra = report.extra
    refs.push(...extra.map((x) => x.fact.id))
  }
  if (f.key.startsWith('noshow:') && period.reopened) {
    const priorCharge = thread.slice(0, -1).findLast((t) => t.fact.closed)
    if (priorCharge) detail = priorCharge.fact.detail + ' ' + detail
  }
  if (f.key.startsWith('deposit:') && !f.closed && !/\b[A-Z]{3} \d/.test(detail)) {
    // A follow-up like “still no deposit” updates the status, not the amount.
    // Attribute the amount to the earlier entry and stop at a settled case.
    const previousNotes = thread.slice(thread.findLastIndex((t) => t.fact.closed) + 1, -1)
    const priced = previousNotes.findLast((t) => /\b[A-Z]{3} \d/.test(t.fact.detail))
    if (priced) detail += ' Earlier record (' + priced.fact.day + ') — ' + priced.fact.detail
  }
  if (f.key.startsWith('stay:') && !f.closed) {
    const booking = thread.find((t) => t.event?.type === 'check_in')
    if (booking && booking !== last) detail += ' Booking record · ' + booking.fact.detail
  }
  const location = f.room ? 'Room ' + f.room + ' · ' : ''
  const label = location + f.title
  const text = [label + ' — ' + detail, action && 'Next step — ' + action, ...flags].filter(Boolean).join(' ')
  return {
    rank: weight(f.key),
    evidence: [...thread, ...extra],
    item: {
      text,
      title: f.title,
      room: f.room,
      detail,
      action,
      priority: f.priority,
      state: period.state,
      refs,
      flags,
      reopened: period.reopened,
      updated: f.day,
      since: period.since,
    },
  }
}

export function generate(feed: Feed) {
  const { hotel, morningDate, events, proseText } = feed
  const start = plusDays(morningDate, -1) + 'T23:00:00.000'
  const end = morningDate + 'T07:00:00.000'
  const warnings: string[] = []
  const rows: Observation[] = []
  const ids = new Set<string>()
  for (const event of events) {
    const local = toLocal(event.timestamp, hotel.timezone)
    if (local > end) continue
    ids.add(event.id)
    rows.push({ event, local, fact: eventFact(event, local.slice(0, 10), local.slice(11, 19)) })
  }
  const eventDays = [...new Set(rows.map((r) => r.fact.day))].sort()
  const prose = parseProse(proseText, morningDate, eventDays, hotel.timezone)
  warnings.push(...prose.warnings)
  for (const fact of prose.facts) {
    const time = fact.time ?? '07:00:00'
    const local = fact.day + 'T' + time + (time.includes('.') ? '' : '.000')
    if (local > end) continue
    if (ids.has(fact.id)) throw new InputError('Source id collision between event and log.')
    ids.add(fact.id)
    rows.push({ fact, local })
  }
  if (!events.length && !proseText.trim()) warnings.push('No input received; verify the feed.')
  else if (!rows.some((r) => r.local >= start))
    warnings.push('No entries found for this shift. Verify coverage before relying on earlier records.')

  const threads = new Map<string, Observation[]>()
  const arrivals = new Map<string, Observation[]>()
  rows.sort(
    (a, b) =>
      a.local.localeCompare(b.local) ||
      (a.fact.line ?? 0) - (b.fact.line ?? 0) ||
      a.fact.id.localeCompare(b.fact.id),
  )
  for (const row of rows) {
    const { key, room } = row.fact
    if (row.event?.type === 'check_in' && room) {
      const list = arrivals.get(room) ?? []
      list.push(row)
      arrivals.set(room, list)
    }
    const thread = threads.get(key) ?? []
    // A successful scan in one room does not resolve another room's backlog.
    if (
      key === 'passport' &&
      row.fact.closed &&
      thread.some((o) => !o.fact.closed && (!row.fact.room || o.fact.room !== row.fact.room)) &&
      !/\b(?:all|backlog)\b.{0,70}(?:submitted|filed|cleared)|全部已提交/i.test(row.fact.source)
    ) {
      row.fact.closed = false
      row.fact.priority = 'act'
      row.fact.flags.push('The update does not confirm closure of the entire passport backlog.')
      row.fact.action = 'Confirm which submissions are still outstanding.'
    }
    thread.push(row)
    threads.set(key, thread)
  }
  const results = [...threads.values()]
    .map((t) => summarise(t, start, end, arrivals))
    .filter((x) => x !== undefined)
  results.sort(
    (a, b) =>
      urgency[a.item.priority] - urgency[b.item.priority] ||
      Number(a.item.state === 'resolved_earlier') - Number(b.item.state === 'resolved_earlier') ||
      a.rank - b.rank ||
      a.item.since.localeCompare(b.item.since) ||
      a.item.refs[0].localeCompare(b.item.refs[0]),
  )
  const items = results.map((r) => r.item)
  const sources = Object.fromEntries(results.flatMap((r) => r.evidence.map((o) => [o.fact.id, evidence(o)])))
  return { morningDate, hotel, items, sources, warnings, shift: { start, end, offset: hotel.timezone } }
}
