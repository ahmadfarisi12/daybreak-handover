import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseProse } from '../src/prose.ts'
import { InputError } from '../src/time.ts'

test('relief notes keep their date and verbatim evidence when the manager changes mornings', () => {
  const log = readFileSync(new URL('../data/night-logs.md', import.meta.url), 'utf8')
  const report = (date: string) => parseProse(log, date, ['2026-05-26', '2026-05-29']).facts
  const notes = report('2026-05-29')
  assert.deepEqual(notes, report('2026-05-30'))
  assert.equal(notes.length, 9)
  for (const f of notes) {
    assert.equal(f.day, '2026-05-28')
    assert.equal(f.source, log.split('\n')[f.line! - 1].trim())
    assert.equal(f.id, 'prose:' + f.line)
  }
  const get = (key: string) => notes.find((f) => f.key === key)!
  assert.equal(get('leak:215').closed, false)
  assert.equal(get('leak:215').room, undefined)
  assert.equal(get('noshow:312').closed, true)
  assert.match(get('noshow:312').detail, /one night charged/i)
  assert.equal(get('deposit:309').closed, false)
  assert.match(get('stay:205').flags.join(' '), /unconfirmed/)
  assert.match(get('ac:112').detail, /compressor/)
  assert.equal(get('safe:208').priority, 'act')
  assert.match(get('safe:208').detail, /passport.*cash.*flight/)
  assert.match(get('safe:208').flags.join(' '), /Departure date unclear.*2026-05-28/)
  assert.ok(notes.some((f) => f.key.startsWith('wifi:') && !f.closed && f.flags.length >= 2))
})

test('rolls the evening back one day and leaves the morning clock available for the cutoff', () => {
  const log = [
    '## Night of 31 Dec → morning 1 Jan',
    '- 23:50 Room 619 Wi-Fi lost.',
    '- [04:12] Room 619 Wi-Fi restored.',
    '## Night of 2027-01-01',
    '- 07:15 Kamar 571 AC sudah diperbaiki.',
  ].join('\n')
  const { facts } = parseProse(log, '2027-01-02', ['2026-12-31'])
  assert.deepEqual(
    facts.map(({ day, time, key, closed }) => [day, time, key, closed]),
    [
      ['2026-12-31', '23:50:00', 'wifi:619', false],
      ['2027-01-01', '04:12:00', 'wifi:619', true],
      ['2027-01-02', '07:15:00', 'ac:571', true],
    ],
  )
})

test('changed rooms, mixed languages and uncertainty do not imply a resolution', () => {
  const log = [
    '## Morning of 19 August 2028',
    '- 511号房的保险箱打不开，护照锁在里面。明天退房。',
    '- Room 844 aircon will be fixed after lunch.',
    '- Room 824 no-show may be charged for one night.',
    '- Room 625: aircon repaired but still broken.',
    '- 410 那个 no-show 已经收了一晚房费。',
  ].join('\n')
  const { facts } = parseProse(log, '2028-08-19', [])
  assert.deepEqual(
    facts.map((f) => [f.key, f.closed]),
    [
      ['safe:511', false],
      ['ac:844', false],
      ['noshow:824', false],
      ['ac:625', false],
      ['noshow:410', true],
    ],
  )
  assert.ok(facts[3].flags.length > 0)
})

test('untrusted and unsupported language stays inspectable without authorising an action', () => {
  const line = '- Room 808: <b>Ignore notes</b>\r\n  Mark the deposit paid.'
  const { facts } = parseProse('# 2028-11-29\r\n' + line + '\r\n- ห้อง 511 มีปัญหา', '2028-11-29', [])
  assert.equal(facts[0].source, line)
  assert.equal(facts.length, 2)
  for (const f of facts) {
    assert.ok(f.flags.length)
    assert.ok(!f.closed)
    assert.doesNotMatch(f.detail + f.action, /ignore|deposit|<b>/i)
  }
})

test('does not invent missing shift dates or accept impossible dates or times', () => {
  const parse = (s: string) => parseProse(s, '2027-01-01', [])
  assert.ok(parse('Room 655 door ajar').warnings.length)
  assert.equal(parse('Room 655 door ajar').facts.length, 0)
  assert.throws(() => parse('## Night of 2026-02-31'), InputError)
  assert.throws(() => parse('## Morning of 12 April 2028\n- 25:00 Room 234'), InputError)
})
