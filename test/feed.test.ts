import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validDate, toLocal } from '../src/domain/clock.ts'
import { InputError } from '../src/domain/model.ts'
import { readFeed } from '../src/ingest/feed.ts'

test('calendar validity is strict across leap years', () => {
  assert.equal(validDate('2024-02-29'), true)
  for (const date of ['2026-02-29', '2026-04-31', '2026-5-30', 'bad']) assert.equal(validDate(date), false)
})

test('preserve a positive fraction immediately after the 07:00 cutoff', () => {
  const cutoff = '2026-05-30T07:00:00.000'
  assert.equal(toLocal('2026-05-29T23:00:00.000000Z', '+08:00'), cutoff)
  assert.ok(toLocal('2026-05-29T23:00:00.000001Z', '+08:00') > cutoff)
})

test('the clock follows the hotel offset, including fractional hours and a year boundary', () => {
  assert.equal(toLocal('2025-12-31T23:15:00Z', '+05:45'), '2026-01-01T05:00:00.000')
  assert.equal(toLocal('2026-01-01T08:00:00+08:00', '-03:30'), '2025-12-31T20:30:00.000')
  for (const v of [
    '2026-05-30T07:00:00',
    '2026-02-30T00:00:00Z',
    '2026-05-30T24:00:00Z',
    '2026-05-30T08:00:00+14:01',
  ]) {
    assert.throws(() => toLocal(v, '+08:00'), InputError)
  }
})

test('reject duplicate ids and incorrectly typed optional fields', () => {
  const feed = { hotel: { id: 'i', name: 'A', timezone: '+00:00' }, morningDate: '2026-05-30', proseText: '' }
  const e = { id: 'a', type: 'note', timestamp: '2026-05-30T06:00Z', status: 'resolved', description: 'ok' }
  for (const events of [[e, e], [{ ...e, room: 23 }], [{ ...e, guest: false }], ['row'], null]) {
    assert.throws(() => readFeed({ ...feed, events }), InputError)
  }
})
