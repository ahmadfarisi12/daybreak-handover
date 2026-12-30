import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test, { type TestContext } from 'node:test'
import { handler } from '../src/http/handler.ts'
import type { Feed } from '../src/domain/model.ts'

const empty: Feed = {
  hotel: { id: 'test-inn', name: 'Test Inn', timezone: '+08:00' },
  events: [],
  proseText: '',
  morningDate: '2026-05-30',
}

async function serve(t: TestContext, build?: Parameters<typeof handler>[0]) {
  const logs: object[] = []
  const server = createServer(handler(build, (entry) => logs.push(entry)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  const post = (body: unknown) =>
    fetch(base + '/handover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  return { base, post, logs }
}

test('GET /sample can be posted directly; logs identify the run without guest names or descriptions', async (t) => {
  const { base, post, logs } = await serve(t)
  const sample = await fetch(base + '/sample')
  assert.equal(sample.status, 200)
  const feed: Feed = await sample.json()
  const response = await post(feed)
  assert.equal(response.status, 200)
  const report = await response.json()
  assert.equal(report.morningDate, feed.morningDate)
  assert.ok(report.items.length > 0)
  const sources: Record<string, { kind: string }> = report.sources
  assert.ok(Object.values(sources).some((s) => s.kind === 'prose'))
  assert.equal(logs.length, 1)
  assert.partialDeepStrictEqual(logs[0], {
    event: 'handover.generated',
    hotel: feed.hotel.id,
    morning: feed.morningDate,
    requestId: response.headers.get('X-Request-Id'),
  })
  const output = JSON.stringify(logs)
  for (const event of feed.events) {
    if (event.guest) assert.ok(!output.includes(event.guest))
    assert.ok(!output.includes(JSON.stringify(event.description).slice(1, -1)))
  }
})

test('malformed JSON, missing inputs, wrong types and impossible dates return 400', async (t) => {
  const { post } = await serve(t)
  const badEvent = {
    id: 'a',
    type: 'note',
    status: 'pending',
    description: 'Check',
    timestamp: '2026-02-30T03:00Z',
  }
  for (const input of [
    '{',
    {},
    { ...empty, events: null },
    { ...empty, proseText: [] },
    { ...empty, morningDate: '2026-02-29' },
    { ...empty, events: [badEvent] },
  ]) {
    const response = await post(input)
    assert.equal(response.status, 400)
    assert.ok((await response.json()).error)
  }
})

test('a valid empty feed returns a warning', async (t) => {
  const { post } = await serve(t)
  const response = await post(empty)
  assert.equal(response.status, 200)
  const report = await response.json()
  assert.deepEqual(report.items, [])
  assert.match(report.warnings.join(' '), /verify the feed/i)
})

test('an empty description is flagged, an incorrectly typed description is invalid', async (t) => {
  const { post } = await serve(t)
  const note = { id: 'blank', timestamp: '2026-05-30T01:00:00+08:00', type: 'note', status: 'resolved' }
  const incomplete = await post({ ...empty, events: [{ ...note, description: '' }] })
  assert.equal(incomplete.status, 200)
  const report = await incomplete.json()
  assert.ok(report.items[0].flags.length)
  assert.equal(report.sources.blank.text, '')
  const invalid = await post({ ...empty, events: [{ ...note, description: 42 }] })
  assert.equal(invalid.status, 400)
})

test('generator failure returns a traceable 500, never an empty success', async (t) => {
  const { post, logs } = await serve(t, () => {
    throw new Error('private detail')
  })
  const response = await post(empty)
  const body = await response.json()
  assert.equal(response.status, 500)
  assert.ok(body.error && body.requestId && !('items' in body))
  assert.partialDeepStrictEqual(logs[0], {
    event: 'handover.failed',
    status: 500,
    hotel: empty.hotel.id,
    morning: empty.morningDate,
    requestId: body.requestId,
    reason: body.error,
  })
  assert.doesNotMatch(JSON.stringify([body, logs]), /private detail/)
})
