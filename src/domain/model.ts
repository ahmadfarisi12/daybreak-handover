export type Priority = 'act' | 'pending' | 'fyi'
export type DeskEvent = {
  id: string
  timestamp: string
  type: string
  description: string
  status: string
  room: string | null
  guest: string | null
}

export type Fact = {
  id: string
  day: string // local calendar day, or handover morning for a shift with no clock time
  time?: string // hotel-local time, including fractions if supplied
  source: string // original description or verbatim excerpt
  line?: number
  key: string // stable topic:room or a unique key if unrelated
  title: string
  detail: string // supported observation in English
  action?: string // recommendation, clearly separated from observation
  room?: string
  priority: Priority
  closed: boolean
  flags: string[] // issues needing review
}

type Hotel = { id: string; name: string; timezone: string }
export type Feed = { hotel: Hotel; morningDate: string; events: DeskEvent[]; proseText: string }

export type Observation = { fact: Fact; local: string; event?: DeskEvent }

export class InputError extends Error {}
