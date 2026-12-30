import { createServer } from 'node:http'
import { handler } from './handler.ts'

const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '127.0.0.1'
createServer(handler()).listen(port, host, () => {
  console.log(JSON.stringify({ event: 'ready', host, port }))
})
