// The browser's copy of the trading day and sessions, run against the server's cases.
// Chicago clock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tradingDay, sessionFor, effectiveWindows } from '../src/utils/tradingDay.js'

test('before 5 pm Chicago is today; from 5 pm it is tomorrow — in winter and in summer', () => {
  assert.equal(tradingDay('2026-12-15T22:59:59Z'), '2026-12-15') // 4:59 pm CST
  assert.equal(tradingDay('2026-12-15T23:00:00Z'), '2026-12-16') // 5:00 pm CST
  assert.equal(tradingDay('2026-07-15T21:59:59Z'), '2026-07-15') // 4:59 pm CDT
  assert.equal(tradingDay('2026-07-15T22:00:00Z'), '2026-07-16') // 5:00 pm CDT
})

test('an Asia trade at 7:43 pm Monday belongs to Tuesday; New York on Tuesday stays Tuesday', () => {
  assert.equal(tradingDay('2026-12-15T01:43:31Z'), '2026-12-15') // Mon 7:43 pm CST
  assert.equal(tradingDay('2026-12-15T16:47:23Z'), '2026-12-15') // Tue 10:47 am CST
  assert.equal(tradingDay('2026-12-15T20:30:00Z'), '2026-12-15') // Tue 2:30 pm CST, NY PM
})

test('the session comes from the entry time on the Chicago clock', () => {
  assert.equal(sessionFor('2026-12-16T01:43:31Z'), 'asia')   // 7:43 pm
  assert.equal(sessionFor('2026-12-15T08:30:00Z'), 'london') // 2:30 am
  assert.equal(sessionFor('2026-12-15T14:30:00Z'), 'ny_am')  // 8:30 am, start is inside
  assert.equal(sessionFor('2026-12-15T17:00:00Z'), 'none')   // 11:00 am, end is outside
  assert.equal(sessionFor('2026-12-15T18:30:00Z'), 'ny_pm')  // 12:30 pm
  assert.equal(sessionFor('2026-12-16T00:38:52Z'), 'none')   // 6:38 pm, before Asia opens
})

test("the trader's own windows apply, including one that runs past midnight; a broken one falls back", () => {
  const mine = { asia: { start: '18:00', end: '02:00' } }
  assert.equal(sessionFor('2026-12-16T00:38:52Z', mine), 'asia') // 6:38 pm
  assert.equal(sessionFor('2026-12-16T07:30:00Z', mine), 'asia') // 1:30 am
  assert.deepEqual(effectiveWindows({ asia: { start: '25:00', end: '23:00' } }).asia, { start: '19:00', end: '23:00' })
})
