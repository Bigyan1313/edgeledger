// Browser copy of backend/src/domain/tradeMath.js and the instrument tables
// it prices with (backend/src/domain/tradeSchema.js), so P&L, risk and R move
// as the form is typed. The server recomputes on save and is the authority;
// test/tradeMath.test.js runs the same cases as the server's tests so the two
// cannot drift apart unnoticed.

export const CONTRACT_SIZES = {
  // Metals — 1 lot = 100 oz gold / 5000 oz silver
  XAUUSD: 100,
  XAGUSD: 5000,
  // FX majors & crosses — 1 lot = 100,000 units of the base currency
  EURUSD: 100_000,
  GBPUSD: 100_000,
  AUDUSD: 100_000,
  NZDUSD: 100_000,
  USDCAD: 100_000,
  USDCHF: 100_000,
  USDJPY: 100_000,
  GBPJPY: 100_000,
  EURJPY: 100_000,
  EURGBP: 100_000,
  // Indices — 1 lot = 1 unit of the index per point
  NAS100: 1,
  US30: 1,
  SPX500: 1,
  GER40: 1,
  UK100: 1,
  // Crypto CFDs — 1 lot = 1 coin
  BTCUSD: 1,
  ETHUSD: 1,
}

export function normalizeSymbol(pair) {
  if (typeof pair !== 'string') return null
  const bare = pair.trim().toUpperCase().replace(/[._-][A-Z0-9]+$/i, '')
  return bare || null
}

export const FUTURES_POINT_VALUES = {
  // Equity indices
  NQ: 20, MNQ: 2,
  ES: 50, MES: 5,
  YM: 5, MYM: 0.5,
  RTY: 50, M2K: 5,
  // Metals
  GC: 100, MGC: 10,
  SI: 5000, SIL: 1000,
  HG: 25000, MHG: 2500,
  // Energy
  CL: 1000, MCL: 100,
  NG: 10000,
  // FX
  '6E': 125000, M6E: 12500,
  '6B': 62500,
  // Rates
  ZN: 1000, ZB: 1000,
  // Crypto
  BTC: 5, MBT: 0.1,
  ETH: 50, MET: 0.1,
}

const MONTH_CODES = 'FGHJKMNQUVXZ'

export function parseFuturesSymbol(pair) {
  if (typeof pair !== 'string') return null
  const s = pair.trim().toUpperCase().replace(/^\//, '')
  const known = (root) => Object.prototype.hasOwnProperty.call(FUTURES_POINT_VALUES, root)
  let m

  if ((m = /^([A-Z0-9]+?)([FGHJKMNQUVXZ])(\d{1,4})$/.exec(s)) && known(m[1])) {
    return { root: m[1], month: m[2], year: Number(m[3]) % 10 }
  }
  if ((m = /^([A-Z0-9]+)\s+(\d{2})-(\d{2})$/.exec(s)) && known(m[1])) {
    const month = MONTH_CODES[Number(m[2]) - 1]
    return month ? { root: m[1], month, year: Number(m[3]) % 10 } : null
  }
  if ((m = /^([A-Z0-9]+?)\d!$/.exec(s)) && known(m[1])) {
    return { root: m[1], month: null, year: null }
  }
  if (known(s)) return { root: s, month: null, year: null }
  return null
}

export function contractSizeFor(pair) {
  // CFD and spot symbols first, unchanged: an existing XAUUSD.pro trade must
  // price exactly as it did before futures were added.
  const symbol = normalizeSymbol(pair)
  if (symbol && CONTRACT_SIZES[symbol] !== undefined) return CONTRACT_SIZES[symbol]
  const future = parseFuturesSymbol(pair)
  return future ? FUTURES_POINT_VALUES[future.root] : null
}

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
