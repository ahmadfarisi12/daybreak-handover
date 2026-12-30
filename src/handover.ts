import { plusDays, toLocal } from './domain/clock.ts'
import { InputError, type Feed, type Observation } from './domain/model.ts'
import { reconcile } from './domain/reconcile.ts'
import { eventFact } from './ingest/events.ts'
import { parseProse } from './ingest/markdown.ts'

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

  const { items, sources } = reconcile(rows, start, end)
  return { morningDate, hotel, items, sources, warnings, shift: { start, end, offset: hotel.timezone } }
}
