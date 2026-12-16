// The browser's copy of the calculator, run against the server's cases.
// and the edges around them. frontend/test/tradeMath.test.js runs the same
// cases against the browser's copy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tradeFigures, realizedR } from '../src/utils/tradeMath.js'

test('MNQ long 10 at 25860.275, 5 out at 25908.25, 5 out at 25926.50, fees 18.80', () => {
  const f = tradeFigures({ pair: 'MNQZ6', direction: 'long', entryPrice: 25860.275, lotSize: 10, partialExits: [{ price: 25908.25, qty: 5 }, { price: 25926.5, qty: 5 }], fees: 18.8 })
  assert.equal(f.grossPnl, 1142)
  assert.equal(f.netPnl, 1123.2)
  assert.equal(f.points, 57.1)
  assert.equal(f.avgExit, 25917.375)
})

test('MGC long 2 at 4200, stop 4195: risk $100', () => {
  assert.equal(tradeFigures({ pair: 'MGC', direction: 'long', entryPrice: 4200, lotSize: 2, stopLoss: 4195 }).riskDollars, 100)
})

test('a $66 loss shows a negative R', () => {
  const f = tradeFigures({ pair: 'MNQ', direction: 'long', entryPrice: 21000, lotSize: 1, stopLoss: 20980, exitPrice: 20967 })
  assert.equal(f.netPnl, -66)
  assert.equal(realizedR(f.netPnl, f.riskDollars), -1.65)
})

test('a loss can never read as a positive R, whatever the inputs', () => {
  for (const [pnl, risk] of [[-66, 40], [-0.01, 1000], [-500, 0.5]]) assert.ok(realizedR(pnl, risk) < 0 || realizedR(pnl, risk) === 0)
  assert.equal(realizedR(-66, -40), null, 'a negative risk is no risk')
})

test('no stop, or a stop on the wrong side: R is blank, never 0', () => {
  const noStop = tradeFigures({ pair: 'MNQ', direction: 'long', entryPrice: 21000, lotSize: 1, exitPrice: 21010 })
  assert.equal(noStop.riskDollars, null)
  assert.equal(realizedR(noStop.netPnl, noStop.riskDollars), null)
  const wrong = tradeFigures({ pair: 'MNQ', direction: 'short', entryPrice: 21000, lotSize: 1, stopLoss: 20990 })
  assert.equal(wrong.stopSide, 'wrong_side')
  assert.equal(wrong.riskDollars, null)
})

test('value per point: MNQ $2, NQ $20, MES $5, ES $50, MGC $10, GC $100, XAUUSD $100, contract codes included', () => {
  const pv = (pair) => tradeFigures({ pair, direction: 'long', entryPrice: 100, lotSize: 1 }).pointValue
  assert.deepEqual(['MNQ', 'NQ', 'MES', 'ES', 'MGC', 'GC', 'XAUUSD', 'MNQZ6', 'ESH7', 'MGCG27', 'XAUUSD.pro'].map(pv), [2, 20, 5, 50, 10, 100, 100, 2, 50, 10, 100])
})

test('add-ons move the average entry and the size; the stop is measured from the average', () => {
  const f = tradeFigures({ pair: 'MNQ', direction: 'long', entryPrice: 21000, lotSize: 1, addOns: [{ price: 21010, qty: 1 }], stopLoss: 20990, exitPrice: 21025 })
  assert.equal(f.qty, 2)
  assert.equal(f.avgEntry, 21005)
  assert.equal(f.grossPnl, 80)   // (21025 − 21005) × 2 × $2
  assert.equal(f.riskDollars, 60) // (21005 − 20990) × 2 × $2
})

test('a short in pieces', () => {
  const f = tradeFigures({ pair: 'MNQH7', direction: 'short', entryPrice: 26400.5, lotSize: 10, partialExits: [{ price: 26363, qty: 5 }, { price: 26337.75, qty: 5 }] })
  assert.equal(f.grossPnl, 1002.5) // the broker's figure for this trade
})

test('planned R comes from the target and stop around the average entry', () => {
  assert.equal(tradeFigures({ pair: 'MNQ', direction: 'long', entryPrice: 21000, lotSize: 1, stopLoss: 20990, takeProfit: 21025 }).plannedR, 2.5)
  assert.equal(tradeFigures({ pair: 'MNQ', direction: 'long', entryPrice: 21000, lotSize: 1, takeProfit: 21025 }).plannedR, null)
})

test('an unknown symbol has no point value, so no P&L is invented', () => {
  const f = tradeFigures({ pair: 'ZZZ', direction: 'long', entryPrice: 10, lotSize: 1, exitPrice: 11 })
  assert.equal(f.pointValue, null)
  assert.equal(f.netPnl, null)
})

// The copy must price exactly as the server does: same tables, same answers.
test('the browser copy matches the server, table for table and case for case', async () => {
  const server = await import('../../backend/src/domain/tradeSchema.js')
  const serverMath = await import('../../backend/src/domain/tradeMath.js')
  const mine = await import('../src/utils/tradeMath.js')
  assert.deepEqual(mine.CONTRACT_SIZES, server.CONTRACT_SIZES)
  assert.deepEqual(mine.FUTURES_POINT_VALUES, server.FUTURES_POINT_VALUES)
  const cases = [
    { pair: 'MNQZ6', direction: 'long', entryPrice: 25860.275, lotSize: 10, partialExits: [{ price: 25908.25, qty: 5 }, { price: 25926.5, qty: 5 }], fees: 18.8, stopLoss: 25840 },
    { pair: 'GC', direction: 'short', entryPrice: 4200, lotSize: 1, addOns: [{ price: 4210, qty: 1 }], stopLoss: 4230, takeProfit: 4150, exitPrice: 4190 },
    { pair: 'XAUUSD.pro', direction: 'long', entryPrice: 2350, lotSize: 0.5, stopLoss: 2355, exitPrice: 2340 },
  ]
  for (const c of cases) assert.deepEqual(mine.tradeFigures(c), serverMath.tradeFigures(c))
})
