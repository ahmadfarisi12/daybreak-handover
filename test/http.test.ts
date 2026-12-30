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

test('browser entry point and linked assets have the expected MIME types and headers', async (t) => {
  const { base } = await serve(t)
  const files = {
    '/': 'text/html',
    '/app.js': 'text/javascript',
    '/styles.css': 'text/css',
    '/sun.svg': 'image/svg+xml',
  }
  let html = ''
  for (const [path, mime] of Object.entries(files)) {
    const response = await fetch(base + path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('Content-Type')?.split(';')[0], mime)
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.match(response.headers.get('Content-Security-Policy') ?? '', /default-src 'self'/)
    const content = await response.text()
    assert.ok(content.trim(), path)
    if (path === '/') html = content
    else assert.ok(html.includes('"' + path + '"'), path)
  }
  assert.match(html, /<input[^>]*type="date"/)
})

test('the sample JSON honours a requested morning instead of the default', async (t) => {
  const { base } = await serve(t)
  const morningDate = '2028-02-29'
  const response = await fetch(base + '/sample?morningDate=' + morningDate)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Content-Type') ?? '', /^application\/json/)
  assert.equal((await response.json()).morningDate, morningDate)
})

test('method, media type and size errors each carry a distinct request ID', async (t) => {
  const { base, post } = await serve(t)
  const url = base + '/handover'
  const requests = [
    [405, await fetch(url)],
    [415, await fetch(url, { method: 'POST', body: JSON.stringify(empty) })],
    [413, await post({ ...empty, proseText: 'x'.repeat(1024 * 1024) })],
  ] as const
  const ids = new Set<string>()
  for (const [status, response] of requests) {
    assert.equal(response.status, status)
    if (status === 405) assert.equal(response.headers.get('Allow'), 'POST')
    const body = await response.json()
    assert.ok(body.error && body.requestId)
    assert.equal(body.requestId, response.headers.get('X-Request-Id'))
    ids.add(body.requestId)
  }
  assert.equal(ids.size, requests.length)
})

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
