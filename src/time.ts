import type { DeskEvent } from './types.ts'

export class InputError extends Error {}

export function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const stamp = Date.parse(s + 'T00:00:00Z')
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === s
}

function offset(zone: string): number {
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

type Hotel = { id: string; name: string; timezone: string }
export type Feed = { hotel: Hotel; morningDate: string; events: DeskEvent[]; proseText: string }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new InputError('Expected a JSON object.')
  return value as Record<string, unknown>
}

function str(value: unknown, field: string, limit = 160): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new InputError(field + ' must be a nonempty string of at most ' + limit + ' characters.')
  }
  return value
}

function optional(value: unknown, field: string) {
  return value == null ? null : str(value, field)
}

export function readFeed(data: unknown): Feed {
  const body = object(data)
  const h = object(body.hotel)
  const hotel = {
    id: str(h.id, 'hotel.id'),
    name: str(h.name, 'hotel.name'),
    timezone: str(h.timezone, 'hotel.timezone'),
  }
  offset(hotel.timezone)
  const morningDate = str(body.morningDate, 'morningDate')
  if (!validDate(morningDate)) throw new InputError('Invalid morningDate. Use YYYY-MM-DD.')
  if (typeof body.proseText !== 'string') throw new InputError('proseText must be a string.')
  if (!Array.isArray(body.events) || body.events.length > 3000)
    throw new InputError('Expected an array of up to 3000 events.')
  const ids = new Set<string>()
  const events = body.events.map((row, i) => {
    const v = object(row)
    const field = 'events[' + i + '].'
    const id = str(v.id, field + 'id')
    if (ids.has(id)) throw new InputError('Duplicate event id at index ' + i + '.')
    ids.add(id)
    const timestamp = str(v.timestamp, field + 'timestamp')
    toLocal(timestamp, hotel.timezone)
    if (typeof v.description !== 'string' || v.description.length > 12000) {
      throw new InputError(field + 'description must be a string of at most 12000 characters.')
    }
    return {
      id,
      timestamp,
      room: optional(v.room, field + 'room'),
      guest: optional(v.guest, field + 'guest'),
      type: str(v.type, field + 'type'),
      status: str(v.status, field + 'status'),
      description: v.description,
    }
  })
  return { hotel, morningDate, events, proseText: body.proseText }
}
