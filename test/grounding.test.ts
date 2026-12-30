import assert from 'node:assert/strict'
import test from 'node:test'
import { parseProse } from '../src/ingest/markdown.ts'

function note(description: string) {
  const { facts } = parseProse('# 2026-05-30\n- Room 781 ' + description, '2026-05-30', [])
  assert.equal(facts.length, 1)
  return facts[0]
}

test('negated repairs stay open while an explicit repair can close the issue', () => {
  for (const detail of [
    'Wi-Fi has not been fixed.',
    'AC has never been repaired.',
    'Leak not yet fully resolved.',
  ]) {
    assert.equal(note(detail).closed, false)
  }
  assert.equal(note('Wi-Fi has been fixed.').closed, true)
})

test('a stuck safe alone does not establish what is inside', () => {
  const safe = note('safe is stuck. No cash or passport inside.')
  assert.equal(safe.priority, 'act')
  assert.doesNotMatch(safe.title + safe.detail, /passport|cash/i)
})

test('a disputed, partial or future payment cannot settle the deposit', () => {
  for (const text of [
    'Guest claims he paid the SGD 100 deposit.',
    'Deposit paid in part. Balance outstanding.',
    'Deposit will be settled tomorrow.',
    'Deposit paid? Unable to verify.',
    'Guest has not paid the deposit.',
    'Deposit taken, then reversed.',
  ]) {
    const fact = note(text)
    assert.equal(fact.closed, false, text)
    assert.notEqual(fact.priority, 'fyi')
    assert.match(fact.action!, /check|verify/i)
  }
})

test('refunds, waivers and reversals are distinct from unpaid debt', () => {
  const waiver = note('prepaid in full, no deposit required.')
  assert.equal(waiver.closed, true)
  assert.equal(waiver.priority, 'fyi')
  assert.equal(waiver.action, undefined)
  const request = note('requested a deposit refund.')
  assert.equal(request.key, 'checkout:781')
  assert.doesNotMatch(request.action!, /collect/i)
  const reversal = note('no-show charged one night but the charge was reversed.')
  assert.match(reversal.detail, /reversed/)
  assert.ok(reversal.flags.length)
  assert.equal(reversal.closed, false)
})
