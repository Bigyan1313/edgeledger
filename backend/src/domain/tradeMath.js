// P&L, risk and R for a trade, from the fills the trader recorded: the first
// entry plus any add-ons in, and the partial exits — or the one exit — out.
// The frontend has a mirror of this file (frontend/src/utils/tradeMath.js) so
// the numbers move as the form is typed; both are tested against the same
// cases, and this one is the authority on save.

import { contractSizeFor } from './tradeSchema.js'

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const round2 = (n) => Math.round(n * 100) / 100
const round6 = (n) => Math.round(n * 1e6) / 1e6
const qtyOf = (legs) => legs.reduce((s, l) => s + l.qty, 0)
const average = (legs) => legs.reduce((s, l) => s + l.price * l.qty, 0) / qtyOf(legs)
const usable = (l) => l && isNum(l.price) && l.price > 0 && isNum(l.qty) && l.qty > 0
const listOf = (v) => (Array.isArray(v) ? v : [])

export function positionLegs(t) {
  const entries = []
  if (isNum(t.entryPrice) && t.entryPrice > 0 && isNum(t.lotSize) && t.lotSize > 0) entries.push({ price: t.entryPrice, qty: t.lotSize })
  for (const a of listOf(t.addOns)) if (usable(a)) entries.push({ price: a.price, qty: a.qty })
  const partials = listOf(t.partialExits).filter(usable).map(p => ({ price: p.price, qty: p.qty }))
  const exits = partials.length
    ? partials
    : isNum(t.exitPrice) && t.exitPrice > 0 && entries.length ? [{ price: t.exitPrice, qty: qtyOf(entries) }] : []
  return { entries, exits }
}

// Where the stop sits: 'ok' on the losing side of the average entry,
// 'wrong_side' on the winning side or at entry, null when there is none.
export function stopSide(direction, entry, stop) {
  if (!isNum(stop) || stop <= 0 || !isNum(entry)) return null
  if (direction === 'long') return stop < entry ? 'ok' : 'wrong_side'
  if (direction === 'short') return stop > entry ? 'ok' : 'wrong_side'
  return null
}

export function tradeFigures(t) {
  const { entries, exits } = positionLegs(t)
  const dir = t.direction === 'long' ? 1 : t.direction === 'short' ? -1 : null
  const pointValue = contractSizeFor(t.pair)
  const qty = qtyOf(entries)
  const exitedQty = qtyOf(exits)
  const avgEntry = qty ? average(entries) : null
  const avgExit = exitedQty ? average(exits) : null

  // Gross from the unrounded average entry, exit by exit — so a position
  // closed in pieces is priced exactly as the broker priced it.
  const gross = dir && avgEntry != null && exits.length && pointValue != null
    ? round2(exits.reduce((s, x) => s + dir * (x.price - avgEntry) * x.qty * pointValue, 0))
    : null
  const fees = isNum(t.fees) && t.fees > 0 ? t.fees : 0
  const side = stopSide(t.direction, avgEntry, t.stopLoss)
  const risk = side === 'ok' && pointValue != null ? round2(Math.abs(avgEntry - t.stopLoss) * qty * pointValue) : null
  const reward = dir && avgEntry != null && isNum(t.takeProfit) && t.takeProfit > 0 ? dir * (t.takeProfit - avgEntry) : null
  const plannedR = side === 'ok' && reward != null && reward > 0 ? round2(reward / Math.abs(avgEntry - t.stopLoss)) : null

  return {
    qty,
    exitedQty,
    avgEntry: avgEntry == null ? null : round6(avgEntry),
    avgExit: avgExit == null ? null : round6(avgExit),
    // The average move per contract, in points, signed: positive is in favour.
    points: dir && avgEntry != null && avgExit != null ? round2(dir * (avgExit - avgEntry)) : null,
    pointValue,
    grossPnl: gross,
    fees,
    netPnl: gross == null ? null : round2(gross - fees),
    riskDollars: risk,
    plannedR,
    stopSide: side,
  }
}

// R is P&L over what was risked. Its sign is the P&L's sign, so a loss can
// never read as a positive R; with no stop, or a stop on the wrong side,
// there is no risk to measure against and R is null — never 0.
export function realizedR(pnl, riskDollars) {
  if (!isNum(pnl) || !isNum(riskDollars) || riskDollars <= 0) return null
  return round2(pnl / riskDollars)
}
