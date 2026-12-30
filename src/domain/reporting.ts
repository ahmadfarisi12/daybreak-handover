import type { Observation } from './model.ts'

// A dated scan backlog is not evidence of the check-in time. Use a matching
// check-in only when the log actually supplies the reporting rule.
export function reporting(thread: Observation[], arrivals: Map<string, Observation[]>, end: string) {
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
