import { readFileSync } from 'node:fs'

const { hotel, events } = JSON.parse(readFileSync(new URL('./data/events.json', import.meta.url), 'utf8'))
const proseText = readFileSync(new URL('./data/night-logs.md', import.meta.url), 'utf8')
const morningDate = process.argv[2] || '2026-05-30'
process.stdout.write(JSON.stringify({ hotel, events, proseText, morningDate }))
