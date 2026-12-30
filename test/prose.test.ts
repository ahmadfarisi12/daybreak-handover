import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseProse } from '../src/ingest/markdown.ts'
import { generate } from '../src/handover.ts'
import { InputError } from '../src/domain/model.ts'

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
  assert.throws(() => parse('## Morning of 12 April 2028\n- 13:00pm Room 234'), InputError)
  assert.throws(() => parse('2028-04-12T05:55:00+24:00 Room 234'), InputError)
})

test('AM, PM and offset timestamps cannot move a post-cutoff fix into the report', () => {
  const proseText = [
    '## Night of 2026-05-29',
    '- 11:30 pm Room 410 Wi-Fi down.',
    '- [12:15AM] Room 410 Wi-Fi still down.',
    '- 07:35am Room 410 Wi-Fi restored.',
    '- 12:00 pm Room 410 Wi-Fi restored.',
    '- 2026-05-30T14:00:00+08:00 Room 410 Wi-Fi restored.',
    '- [2026-05-29T23:00:00Z] Room 411 Wi-Fi down.',
    '- 2026-05-29T23:00:00.000001Z Room 411 Wi-Fi restored.',
    '- 07:00:00.001 Room 411 Wi-Fi restored.',
  ].join('\n')
  const hotel = { id: 'test', name: 'Example', timezone: '+08:00' }
  const { items, sources } = generate({ hotel, morningDate: '2026-05-30', events: [], proseText })
  assert.equal(items.length, 2)
  assert.ok(items.every((item) => item.priority === 'pending'))
  assert.deepEqual(Object.keys(sources).sort(), ['prose:2', 'prose:3', 'prose:7'])
  assert.equal(sources['prose:2'].local, '2026-05-29T23:30:00.000')
  assert.equal(sources['prose:3'].local, '2026-05-30T00:15:00.000')
  assert.equal(sources['prose:7'].local, '2026-05-30T07:00:00.000')
})

test('Thai and full-width clock prefixes obey the cutoff and keep their original spelling', () => {
  const hotel = { id: 'desk', name: 'Desk', timezone: '+08:00' }
  for (const heading of ['## คืนวันที่๒๐๒๖-๐๕-๒๙', '## 夜勤２０２６－０５－２９', '## Night of 2026-05-29']) {
    const lines = [
      heading,
      '- ๒๓:๕๙ ห้อง ๔๒๖ แอร์เสีย',
      '- ０７：００ ４２６号室のエアコンはまだ故障中。',
      '- ๐๗:๐๑ ห้อง ๔๒๖ แอร์ซ่อมแล้ว',
      '- ０７：０５ ４２６号室のエアコンは修理済み。',
    ]
    const { items, sources } = generate({
      hotel,
      morningDate: '2026-05-30',
      events: [],
      proseText: lines.join('\n'),
    })
    assert.equal(items.length, 1, heading)
    assert.equal(items[0].priority, 'act')
    assert.equal(items[0].room, '426')
    assert.deepEqual(items[0].refs, ['prose:2', 'prose:3'])
    assert.deepEqual(
      items[0].refs.map((id) => sources[id].text),
      lines.slice(1, 3),
    )
    assert.equal(sources['prose:2'].local, '2026-05-29T23:59:00.000')
    assert.equal(sources['prose:3'].local, '2026-05-30T07:00:00.000')
  }
  assert.throws(
    () => parseProse('## Night of 2026-05-29\n- ๒๕:๐๐ ห้อง ๔๒๖ แอร์เสีย', '2026-05-30', []),
    InputError,
  )
})

test('an undated shift does not inherit the last dated section', () => {
  const log = '## Night of 2026-05-29\n- Room 411 AC broken\n## Next shift\n- Room 411 AC fixed'
  const { facts, warnings } = parseProse(log, '2026-05-30', [])
  assert.deepEqual(
    facts.map((f) => f.id),
    ['prose:2'],
  )
  assert.match(warnings.join(' '), /Undated/)
})

test('a dated night label starts the shift, including across New Year', () => {
  const labels = ['Noche del', 'Nuit du', 'คืนวันที่', 'Malam', 'Đêm', '夜班', '夜勤', '야간 근무']
  for (const label of labels) {
    const source = '- 01:10 Room 901 Wi-Fi down.'
    const heading = label + (label === 'คืนวันที่' ? '' : ' ') + '2026-12-31'
    for (const prefix of ['## ', '']) {
      const proseText = [
        prefix + heading,
        '- 23:10 Room 901 Wi-Fi down.',
        source,
        '- 07:01 Room 901 Wi-Fi restored.',
      ].join('\n')
      const hotel = { id: 'demo', name: 'Example', timezone: '+08:00' }
      const report = (morningDate: string) => generate({ hotel, morningDate, events: [], proseText })
      assert.equal(report('2026-12-31').items.length, 0, heading)
      const { sources } = report('2027-01-01')
      assert.deepEqual(Object.keys(sources), ['prose:2', 'prose:3'], heading)
      assert.equal(sources['prose:2'].local, '2026-12-31T23:10:00.000')
      assert.equal(sources['prose:3'].local, '2027-01-01T01:10:00.000')
      assert.equal(sources['prose:3'].text, source)
    }
  }
})

test('an explicit morning or end date wins and an undated shift starts a new section', () => {
  for (const label of ['Mañana', 'Matin du', 'เช้าวันที่', 'Pagi', 'Sáng', '早班', '朝', '아침']) {
    const log = [
      '## ' + label + ' 2027-01-01',
      '- Room 901 Wi-Fi down.',
      '## Malam 2027-01-01 → 2027-01-02',
      '- Room 902 Wi-Fi down.',
      '## Noche / Mañana 2027-01-03',
      '- Room 903 Wi-Fi down.',
      '## ' + label,
      '- Room 903 Wi-Fi restored.',
    ].join('\n')
    const { facts, warnings } = parseProse(log, '2027-01-03', [])
    assert.deepEqual(
      facts.map((f) => f.day),
      ['2027-01-01', '2027-01-02', '2027-01-03'],
      label,
    )
    assert.match(warnings.join(' '), /Undated/)
  }
})
