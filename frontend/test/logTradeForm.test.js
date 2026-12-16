// The Log Trade form's model: times on the trader's clock become UTC, an exit
// price makes a closed trade, and the live numbers follow the server's rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyForm, toPayload, liveFigures, landing, exitInstant, tradeToForm } from '../src/components/logtrade/form.js'

const TZ = 'America/Chicago'
const base = (over = {}) => ({
  ...emptyForm({ timeZone: TZ, accountId: 7 }),
  pair: 'MNQZ6', direction: 'long', entryPrice: '25860.275', lotSize: '10', date: '2026-12-15', entryTime: '19:43', ...over,
})

test('nothing is pre-chosen: no direction, grade or yes/no answer', () => {
  const f = emptyForm({ timeZone: TZ })
  assert.equal(f.direction, '')
  assert.equal(f.grade, '')
  assert.equal(f.followedPlan, '')
  assert.match(f.date, /^\d{4}-\d{2}-\d{2}$/)
  assert.match(f.entryTime, /^\d{2}:\d{2}$/)
})

test('the entry is read on the trader’s clock and sent as UTC', () => {
  const p = toPayload(base(), { timeZone: TZ, account: { brokerAccountNumber: 'LFE-1' } })
  assert.equal(p.entryTimeUtc, '2026-12-16T01:43:00.000Z')
  assert.equal(p.brokerAccountId, 'LFE-1', "the account's own number")
  assert.equal(p.captureTimezone, TZ)
})

test('no exit price: an open trade with no result fields; an exit price: a closed one', () => {
  const open = toPayload(base(), { timeZone: TZ })
  assert.equal('exitPrice' in open, false)
  const closed = toPayload(base({ exitPrice: '25917.375', fees: '18.80' }), { timeZone: TZ })
  assert.equal(closed.exitPrice, 25917.375)
  assert.equal(closed.fees, 18.8)
  assert.equal(closed.pnl, null, 'left blank, worked out on the server')
})

test('closed on another day: the exit has its own date and time', () => {
  assert.equal(exitInstant(base({ closedOtherDay: true, exitDate: '2026-12-16', exitTime: '09:00' }), TZ), '2026-12-16T15:00:00.000Z')
  assert.equal(exitInstant(base(), TZ), null, 'same day with no exit time: unknown, not invented')
})

test('the session and trading day come from the entry time; a chosen session wins', () => {
  const auto = landing(base(), TZ)
  assert.deepEqual([auto.day, auto.session, auto.auto], ['2026-12-16', 'asia', true])
  assert.equal(landing(base({ session: 'london' }), TZ).session, 'london')
  assert.equal(toPayload(base(), { timeZone: TZ }).marketSession, 'asia')
})

test('the live numbers: worked out, overridden by a typed P&L, and R signed by the P&L', () => {
  const f = liveFigures(base({ exitPrice: '25917.375', fees: '18.80', stopLoss: '25840' }))
  assert.equal(f.grossPnl, 1142)
  assert.equal(f.pnl, 1123.2)
  assert.ok(f.rMultiple > 0)
  const typed = liveFigures(base({ exitPrice: '25917.375', stopLoss: '25840', pnl: '-66' }))
  assert.equal(typed.pnl, -66)
  assert.ok(typed.rMultiple < 0, 'a loss never reads as a positive R')
  assert.equal(liveFigures(base({ exitPrice: '25917.375' })).rMultiple, null, 'no stop: no R')
})

test('a saved trade reads back into the form on the trader’s clock', () => {
  const f = tradeToForm({ accountId: 7, pair: 'MNQZ6', direction: 'short', entryTimeUtc: '2026-12-16T01:43:31.000Z', exitTimeUtc: '2026-12-16T15:00:00.000Z', entryPrice: 26400.5, lotSize: 10, followedChecklist: false, grade: 'B' }, TZ)
  assert.deepEqual([f.date, f.entryTime, f.followedPlan, f.grade], ['2026-12-15', '19:43:31', 'false', 'B'])
  assert.equal(f.closedOtherDay, true)
})
