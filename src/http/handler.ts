import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { generate } from '../handover.ts'
import { InputError } from '../domain/model.ts'
import { readFeed } from '../ingest/feed.ts'

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/sun.svg', ['sun.svg', 'image/svg+xml']],
])
const MAX_BYTES = 1_048_576
class TooLarge extends Error {}

async function bodyOf(req: IncomingMessage) {
  if (Number(req.headers['content-length']) > MAX_BYTES) throw new TooLarge()
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > MAX_BYTES) throw new TooLarge()
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new InputError('Malformed JSON.')
  }
}

// Keep the HTTP boundary injectable so tests can exercise a throwing generator.
export function handler(build = generate, log = (entry: object) => console.log(JSON.stringify(entry))) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID()
    const started = performance.now()
    const path = req.url?.split('?')[0] ?? ''
    const context: Record<string, unknown> = { requestId }
    res.setHeader('X-Request-Id', requestId)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    function json(status: number, value: unknown) {
      const text = JSON.stringify(value)
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(text)
    }
    try {
      const file = files.get(path)
      if (req.method === 'GET' && file) {
        const bytes = readFileSync('public/' + file[0])
        res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' })
        return void res.end(bytes)
      }
      if (req.method === 'GET' && path === '/sample') {
        const { hotel, events } = JSON.parse(readFileSync('data/events.json', 'utf8'))
        const date = new URL(req.url!, 'http://localhost').searchParams.get('morningDate') ?? '2026-05-30'
        return json(200, {
          hotel,
          events,
          proseText: readFileSync('data/night-logs.md', 'utf8'),
          morningDate: date,
        })
      }
      if (path !== '/handover') return json(404, { error: 'Route not found.', requestId })
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        return json(405, { error: 'Use POST /handover.', requestId })
      }
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return json(415, { error: 'Expected application/json.', requestId })
      }
      const raw = await bodyOf(req)
      // Keep tenant and morning on validation errors without recording arbitrary notes.
      if (typeof raw?.hotel?.id === 'string' && /^[\w.-]{1,80}$/.test(raw.hotel.id))
        context.hotel = raw.hotel.id
      if (typeof raw?.morningDate === 'string' && /^\d{4}-\d\d-\d\d$/.test(raw.morningDate))
        context.morning = raw.morningDate
      const feed = readFeed(raw)
      const report = build(feed)
      const stats = report.items.reduce<Record<string, number>>((counts, item) => {
        counts[item.state] = (counts[item.state] ?? 0) + 1
        return counts
      }, {})
      log({
        ...context,
        event: 'handover.generated',
        elapsedMs: Math.round(performance.now() - started),
        offset: feed.hotel.timezone,
        received: feed.events.length,
        sources: Object.keys(report.sources).length,
        states: stats,
        warnings: report.warnings,
        review: report.items
          .filter((i) => i.flags.length || i.reopened)
          .map((i) => ({
            refs: i.refs,
            state: i.state,
            reasons: [...(i.reopened ? ['reopened'] : []), ...i.flags.map((f) => f.split('.')[0])],
          })),
      })
      json(200, report)
    } catch (err) {
      const status = err instanceof TooLarge ? 413 : err instanceof InputError ? 400 : 500
      const error =
        err instanceof InputError
          ? err.message
          : status === 413
            ? 'Request exceeds 1 MiB.'
            : 'Could not generate the handover.'
      log({
        ...context,
        event: 'handover.failed',
        status,
        reason: error,
        category: err instanceof Error ? err.name : 'unknown',
      })
      json(status, { error, requestId })
    }
  }
}
