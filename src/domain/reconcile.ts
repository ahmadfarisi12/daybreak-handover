import type { Observation, Priority } from './model.ts'
import { reporting } from './reporting.ts'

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

export function reconcile(rows: Observation[], start: string, end: string) {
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
  return { items, sources }
}
