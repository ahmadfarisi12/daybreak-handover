import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { generate } from '../src/handover.ts'
import { readFeed } from '../src/ingest/feed.ts'

const feed = readFeed({
  ...JSON.parse(readFileSync('data/events.json', 'utf8')),
  proseText: readFileSync('data/night-logs.md', 'utf8'),
  morningDate: '2026-05-30',
})
const day = (n: number) => generate({ ...feed, morningDate: '2026-05-' + n })
const find = (n: number, ref: string) => {
  const item = day(n).items.find((i) => i.refs.includes(ref))
  assert.ok(item, ref)
  return item
}

test('a later note about an outstanding deposit preserves the amount and the earlier source', () => {
  const deposit = find(29, 'evt_0007')
  assert.equal(deposit.state, 'still_open')
  assert.match(deposit.text, /SGD 100/)
  assert.ok(deposit.refs.some((s) => s.startsWith('prose:')))
  assert.ok(!deposit.refs.includes('evt_0006'))
  assert.ok(!deposit.refs.includes('evt_0014'))
  assert.match(find(30, 'evt_0014').flags.join(' '), /Departure date unclear.*2026-05-30/)
})

test('a confirmed deposit in a later log closes the original thread without requesting payment again', () => {
  const deposit = feed.events.find((event) => event.id === 'evt_0007')!
  for (const wording of [
    'The guest paid the SGD 100 deposit.',
    'Deposit settled in cash.',
    'Deposit now paid in full.',
  ]) {
    const proseText = '## Night of 2026-05-29\n- 309 — ' + wording
    const result = generate({ ...feed, events: [deposit], proseText })
    assert.equal(result.items.length, 1)
    const [item] = result.items
    assert.equal(item.state, 'newly_resolved', wording)
    assert.equal(item.priority, 'fyi')
    assert.equal(item.action, undefined)
    assert.deepEqual(item.refs, [deposit.id, 'prose:2'])
  }
})

test('the leak resolves on the 29th and stays closed on the 30th', () => {
  assert.equal(find(28, 'evt_0008').state, 'still_open')
  assert.equal(find(29, 'evt_0008').state, 'newly_resolved')
  assert.equal(find(29, 'evt_0008').refs.length, 3)
  assert.equal(find(30, 'evt_0008').state, 'resolved_earlier')
  assert.equal(find(30, 'evt_0008').priority, 'fyi')
})

test('a repair followed by an explicit recurrence stays actionable in both input formats', () => {
  const leak = feed.events.find((e) => e.id === 'evt_0008')!
  const description = 'Leak near room 215 was repaired but is leaking again.'
  const update = {
    ...leak,
    description,
    id: 'repair',
    status: 'resolved',
    timestamp: '2026-05-30T01:15+08:00',
  }
  for (const input of [
    { events: [leak, update], proseText: '' },
    { events: [leak], proseText: '## Night of 2026-05-29\n- ' + description },
  ]) {
    const { items, sources } = generate({ ...feed, ...input })
    assert.equal(items.length, 1)
    assert.equal(items[0].state, 'still_open')
    assert.equal(items[0].priority, 'act')
    assert.ok(items[0].flags.length)
    assert.equal(items[0].refs.length, 2)
    assert.ok(sources[items[0].refs[1]].text.includes(description))
  }
})

test('a confirmation of an earlier repair is not a new resolution', () => {
  const original = feed.events[1]
  const repair = { ...original, id: 'repair', status: 'resolved', description: 'Aircon repaired.' }
  const events = [
    original,
    { ...repair, timestamp: '2026-05-29T02:00:00+08:00' },
    { ...repair, id: 'confirmation', timestamp: '2026-05-30T02:00:00+08:00' },
  ]
  const [item] = generate({ ...feed, events, proseText: '' }).items
  assert.equal(item.state, 'resolved_earlier')
  assert.equal(item.updated, '2026-05-30')
  assert.deepEqual(item.refs, [original.id, 'repair', 'confirmation'])
})

test('a same-shift repair and recurrence starts a new open period, even with later updates', () => {
  const original = feed.events[1]
  const events = [
    original,
    {
      ...original,
      id: 'repair',
      timestamp: '2026-05-29T23:10:00+08:00',
      status: 'resolved',
      description: 'Aircon repaired.',
    },
    { ...original, id: 'again', timestamp: '2026-05-29T23:40:00+08:00', description: 'Aircon failed again.' },
    {
      ...original,
      id: 'update',
      timestamp: '2026-05-30T01:00:00+08:00',
      description: 'Aircon still broken.',
    },
  ]
  const [item] = generate({ ...feed, events, proseText: '' }).items
  assert.equal(item.state, 'new_tonight')
  assert.equal(item.reopened, true)
  assert.equal(item.since, '2026-05-29')
  assert.equal(item.updated, '2026-05-30')
  const [next] = generate({ ...feed, events, proseText: '', morningDate: '2026-05-31' }).items
  assert.equal(next.state, 'still_open')
  assert.equal(next.since, item.since)
})

test('a reported charge reconciles the no-show and a subsequent dispute reopens it', () => {
  assert.equal(find(28, 'evt_0010').state, 'newly_resolved')
  const dispute = find(29, 'evt_0012')
  assert.ok(dispute.reopened)
  assert.equal(dispute.since, '2026-05-28')
  assert.match(dispute.detail, /one night/i)
  assert.match(dispute.text, /21:00/)
  assert.equal(find(30, 'evt_0010').state, 'still_open')
})

test('29 May does not borrow repairs, backlogs or deadlines from 30 May', () => {
  const early = day(29)
  assert.ok(!early.sources.evt_0014 && !early.sources.evt_0019 && !early.sources.evt_0018)
  assert.doesNotMatch(JSON.stringify(early.items), /48 hours|48h|has arrived|back online/i)
  const report = find(30, 'evt_0019')
  assert.match(report.action!, /overdue/i)
  assert.doesNotMatch(find(29, 'evt_0009').action!, /overdue/i)
  assert.ok(report.refs.includes('evt_0001'))
  assert.match(report.text, /204.*2026-05-27 23:14/)
  assert.match(report.flags.join(' '), /207, 210, 211/)
  assert.equal(find(30, 'evt_0018').state, 'still_open')
})

test('uncertain records retain warnings; financial proposals stay unapproved', () => {
  const today = day(30)
  assert.equal(today.items[0].room, '208')
  assert.match(today.items[0].text, /passport.*cash/i)
  assert.match(today.items[0].flags.join(' '), /departure/i)
  assert.match(find(30, 'evt_0024').flags.join(' '), /unconfirmed/i)
  assert.ok(find(29, 'evt_0015').flags.length)
  assert.match(find(30, 'evt_0023').action!, /hold/i)
  assert.match(find(30, 'evt_0025').action!, /do not collect/i)
  assert.doesNotMatch(JSON.stringify(today.items), /SGD 1000|all clear/i)
  assert.match(today.sources.evt_0026.text, /SGD 1000/)
})

test('every reference points to verbatim input; repeated and reordered events agree', () => {
  for (const d of [29, 30]) {
    const result = day(d)
    for (const item of result.items) {
      assert.ok(item.refs.length)
      for (const id of item.refs) {
        const s = result.sources[id]
        if (s.kind === 'prose') assert.ok(feed.proseText.includes(s.text))
        else assert.equal(s.text, feed.events.find((e) => e.id === id)?.description)
      }
    }
    assert.deepEqual(
      result,
      generate({ ...feed, events: [...feed.events].reverse(), morningDate: result.morningDate }),
    )
  }
})

test('hotel-local 07:00 is inclusive to the instant and a later event is not evidence', () => {
  const events = ['2026-05-29T15:00:00Z', '2026-05-29T23:00:00Z', '2026-05-29T23:00:00.001Z'].map(
    (timestamp, i) => ({ ...feed.events[1], timestamp, id: 'time' + i }),
  )
  const result = generate({ ...feed, events, proseText: '' })
  assert.deepEqual(result.items[0].refs, ['time0', 'time1'])
  assert.equal(result.items[0].state, 'new_tonight')
  assert.ok(!result.sources.time2)
})

test('conflicting simultaneous reports stay open regardless of ID order until a later confirmation', () => {
  const original = feed.events[1]
  const timestamp = '2026-05-30T01:30:00+08:00'
  for (const [openId, closedId] of [
    ['a', 'b'],
    ['b', 'a'],
  ]) {
    const fault = { ...original, timestamp, id: openId, description: 'AC still broken.' }
    const repair = { ...fault, id: closedId, status: 'resolved', description: 'AC fixed.' }
    const input = { ...feed, events: [original, fault, repair], proseText: '' }
    const report = generate(input)
    const [item] = report.items
    assert.equal(item.state, 'still_open')
    assert.equal(item.priority, 'act')
    assert.equal(item.reopened, false)
    assert.match(item.flags.join(' '), /conflicting/i)
    assert.deepEqual(item.refs, [original.id, 'a', 'b'])
    assert.equal(report.sources[closedId].text, 'AC fixed.')
    assert.equal(report.sources[openId].text, 'AC still broken.')
    input.events.push({ ...repair, id: 'confirmed', timestamp: '2026-05-30T02:00:00+08:00' })
    const [later] = generate(input).items
    assert.equal(later.state, 'newly_resolved')
    assert.equal(later.flags.length, 0)
    assert.equal(later.refs.length, 4)
  }
})

test('partial passport submission cannot close unrelated cases', () => {
  const events = [
    { ...feed.events[2], id: 'a', room: '533', timestamp: '2026-05-28T06:30:00+08:00' },
    { ...feed.events[2], id: 'b', room: '444', timestamp: '2026-05-28T06:31:00+08:00' },
    {
      ...feed.events[2],
      id: 'c',
      room: '533',
      status: 'resolved',
      description: 'Passport submitted.',
      timestamp: '2026-05-30T02:00:00+08:00',
    },
  ]
  const single = generate({ ...feed, events: [events[0], events[2]], proseText: '' })
  assert.equal(single.items[0].state, 'newly_resolved')
  const multi = generate({ ...feed, events, proseText: '' })
  assert.equal(multi.items[0].state, 'still_open')
  assert.match(multi.items[0].text, /444/)
  assert.ok(multi.items[0].flags.length)
})

test('a timed prose resolution after 07:00 is excluded until the following handover', () => {
  const proseText = '## Night of 2026-05-29\n- 23:20 Room 450 Wi-Fi dropping\n- 07:01 Room 450 Wi-Fi restored'
  const result = generate({ ...feed, events: [], proseText })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].priority, 'pending')
  assert.deepEqual(Object.keys(result.sources), ['prose:2'])
})
