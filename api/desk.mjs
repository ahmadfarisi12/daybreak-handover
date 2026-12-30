import { handler } from '../dist/http/handler.js'

// Normalize the rewritten URL before using the same Node handler as local runs.
const serve = handler()
export default function desk(req, res) {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/api/desk') {
    url.pathname = url.searchParams.get('route') === 'sample' ? '/sample' : '/handover'
    req.url = url.pathname + url.search
  }
  return serve(req, res)
}
