import { InputError } from './model.ts'

export function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const stamp = Date.parse(s + 'T00:00:00Z')
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === s
}

export function offset(zone: string): number {
  if (zone === 'Z') return 0
  const parts = /^([+-])(\d\d):([0-5]\d)$/.exec(zone)
  if (!parts) throw new InputError('Expected hotel or timestamp offset such as +08:00.')
  const minutes = Number(parts[2]) * 60 + Number(parts[3])
  if (minutes > 840) throw new InputError('Offset outside ±14:00.')
  return minutes * (parts[1] === '-' ? -1 : 1)
}

// Shift an instant onto a UTC-shaped local clock, independent of the server's TZ.
export function toLocal(timestamp: string, zone: string): string {
  const match =
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(Z|[+-]\d\d:\d\d)$/.exec(timestamp)
  if (!match || !validDate(match[1])) throw new InputError('Expected a valid ISO timestamp with UTC offset.')
  offset(match[2])
  const local = new Date(Date.parse(timestamp) + offset(zone) * 60000)
  if (!Number.isFinite(local.getTime())) throw new InputError('Invalid timestamp.')
  // Keep sub-millisecond data when a request straddles the exact cutoff.
  const tail = timestamp.match(/\.(?:\d{3})(\d{1,6})/)?.[1]?.replace(/0+$/, '') ?? ''
  return local.toISOString().slice(0, 23) + tail
}

export function plusDays(day: string, days: number): string {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
