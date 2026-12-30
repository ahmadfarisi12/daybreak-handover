import { InputError, type Feed } from '../domain/model.ts'
import { offset, toLocal, validDate } from '../domain/clock.ts'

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
