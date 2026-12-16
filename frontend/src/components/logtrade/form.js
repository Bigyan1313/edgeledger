// The Log Trade form's model: an empty form, a saved trade as a form, the
// live numbers, and the payload the server receives. Pure — no React — so the
// conversions are testable on their own (test/logTradeForm.test.js).

import { tradeFigures, realizedR } from '../../utils/tradeMath.js'
import { sessionFor, tradingDay } from '../../utils/tradingDay.js'
import { zonedInputToIso, isoToZonedInput } from '../../utils/datetime.js'

const num = (v) => (v === '' || v == null ? null : Number(v))
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

// Today's date and the time now, on the trader's own clock.
export function nowParts(timeZone) {
  const [date, time] = isoToZonedInput(new Date().toISOString(), timeZone).split('T')
  return { date, time: time.slice(0, 5) }
}

// Nothing a judgement is pre-chosen: direction, grade and the yes/no answers
// start empty and must be picked. The date and time start at now, and the
// account at whichever one the trader is working on.
export function emptyForm({ timeZone, accountId = null }) {
  const { date, time } = nowParts(timeZone)
  return {
    name: '',
    pair: '',
    date,
    entryTime: time,
    assetClass: 'futures',
    tradeType: '',
    direction: '',
    session: '',          // '' means "from the entry time"
    followedPlan: '',
    accountId,
    entryPrice: '',
    exitPrice: '',
    stopLoss: '',
    takeProfit: '',
    lotSize: '',
    fees: '',
    pnl: '',              // '' means "worked out"
    plannedR: '',         // '' means "from target and stop"
    grade: '',
    notes: '',
    exitNotes: '',
    closedOtherDay: false,
    exitDate: '',
    exitTime: '',
    screenshots: [],
    brokerPositionId: '',
    // Advanced
    partialExits: [],     // [{ price, qty, time }] as typed
    addOns: [],
    mae: '',
    mfe: '',
    exitReason: '',
    technicalSetup: '',
    liquidityTargets: [],
    confluences: [],
    confirmations: [],
    bonusConfluences: [],
    revengeTrade: '',
    emotionsPositive: [],
    emotionsNegative: [],
  }
}

export const CHIP_LIST_FIELDS = ['liquidityTargets', 'confluences', 'confirmations', 'bonusConfluences', 'emotionsPositive', 'emotionsNegative']

const legTime = (iso, timeZone) => (iso ? isoToZonedInput(iso, timeZone).split('T')[1].slice(0, 8) : '')
const legToForm = (timeZone) => (l) => ({ price: str(l.price), qty: str(l.qty), time: legTime(l.time, timeZone) })

const str = (v) => (v == null ? '' : String(v))

// A saved trade as a form, read on the trader's clock.
export function tradeToForm(t, timeZone) {
  const [date, time] = t.entryTimeUtc ? isoToZonedInput(t.entryTimeUtc, timeZone).split('T') : ['', '']
  const [exitDate, exitTime] = t.exitTimeUtc ? isoToZonedInput(t.exitTimeUtc, timeZone).split('T') : ['', '']
  return {
    ...emptyForm({ timeZone, accountId: t.accountId ?? null }),
    name: str(t.name),
    pair: str(t.pair),
    date,
    entryTime: (time ?? '').slice(0, 8),
    assetClass: t.assetClass ?? 'futures',
    tradeType: t.tradeType ?? '',
    direction: t.direction ?? '',
    session: t.marketSession ?? '',
    followedPlan: t.followedChecklist == null ? '' : String(t.followedChecklist),
    entryPrice: str(t.entryPrice),
    exitPrice: str(t.exitPrice),
    stopLoss: str(t.stopLoss),
    takeProfit: str(t.takeProfit),
    lotSize: str(t.lotSize),
    fees: str(t.fees),
    pnl: str(t.pnl),
    plannedR: str(t.plannedR),
    grade: t.grade ?? '',
    notes: str(t.notes),
    exitNotes: str(t.exitNotes),
    closedOtherDay: Boolean(exitDate && exitDate !== date),
    exitDate: exitDate ?? '',
    exitTime: (exitTime ?? '').slice(0, 8),
    screenshots: t.screenshots ?? [],
    brokerPositionId: str(t.brokerPositionId),
    partialExits: (t.partialExits ?? []).map(legToForm(timeZone)),
    addOns: (t.addOns ?? []).map(legToForm(timeZone)),
    mae: str(t.mae),
    mfe: str(t.mfe),
    exitReason: str(t.exitReason),
    technicalSetup: str(t.technicalSetup),
    ...Object.fromEntries(CHIP_LIST_FIELDS.map(k => [k, t[k] ?? []])),
    revengeTrade: t.revengeTrade == null ? '' : String(t.revengeTrade),
  }
}

// The rows of a leg list that have anything typed in them, as numbers.
export const typedLegs = (list) => (list ?? []).filter(l => l.price !== '' || l.qty !== '' || l.time)
const legNumbers = (list) => typedLegs(list).map(l => ({ price: num(l.price), qty: num(l.qty) }))

// "HH:MM" or "HH:MM:SS" on a date, in the trader's zone, as a UTC instant.
export function toInstant(date, time, timeZone) {
  if (!date || !/^\d{2}:\d{2}(:\d{2})?$/.test(time ?? '')) return null
  try { return zonedInputToIso(`${date}T${time}`, timeZone) } catch { return null }
}

export const entryInstant = (form, timeZone) => toInstant(form.date, form.entryTime, timeZone)

// The exit's instant: on another day, its own date and time; on the same
// day, the exit time if one was given. Otherwise unknown.
// With partials and no exit time of its own, the last partial's time is the
// exit.
export function exitInstant(form, timeZone) {
  const day = form.closedOtherDay ? form.exitDate : form.date
  if (form.exitTime) return toInstant(day, form.exitTime, timeZone)
  const last = typedLegs(form.partialExits).map(l => l.time).filter(Boolean).sort().at(-1)
  if (last) return toInstant(day, last, timeZone)
  return form.closedOtherDay ? toInstant(form.exitDate, '00:00', timeZone) : null
}

export const hasPartials = (form) => typedLegs(form.partialExits).length > 0
export const hasExit = (form) => form.exitPrice !== '' || hasPartials(form)

// The day an exit happened on: the exit date when it closed on another day.
const exitDay = (form) => (form.closedOtherDay && form.exitDate ? form.exitDate : form.date)
const legsPayload = (list, day, timeZone) => typedLegs(list).map(l => ({ price: num(l.price), qty: num(l.qty), time: l.time ? toInstant(day, l.time, timeZone) : null }))

// The numbers as the form stands: P&L, risk and R, worked out the way the
// server will; a P&L typed in overrides the worked-out one.
export function liveFigures(form) {
  const f = tradeFigures({
    pair: form.pair.trim(), direction: form.direction,
    entryPrice: num(form.entryPrice), lotSize: num(form.lotSize),
    stopLoss: num(form.stopLoss), takeProfit: num(form.takeProfit),
    exitPrice: num(form.exitPrice), fees: num(form.fees),
    partialExits: legNumbers(form.partialExits), addOns: legNumbers(form.addOns),
  })
  const pnl = form.pnl !== '' && isNum(num(form.pnl)) ? num(form.pnl) : f.netPnl
  return { ...f, pnl, pnlOverridden: form.pnl !== '', rMultiple: realizedR(pnl, f.riskDollars) }
}

// Which session and trading day the entry lands in.
export function landing(form, timeZone, sessionWindows) {
  const at = entryInstant(form, timeZone)
  if (!at) return { at: null, day: null, session: form.session || null, auto: !form.session }
  return { at, day: tradingDay(at), session: form.session || sessionFor(at, sessionWindows), auto: !form.session }
}

// The request body. Blank optional fields are sent as null, so the server
// stores "not given" rather than an empty string; a P&L or planned R left
// blank is worked out on the server.
export function toPayload(form, { timeZone, sessionWindows, account }) {
  const at = entryInstant(form, timeZone)
  const closed = hasExit(form)
  const where = landing(form, timeZone, sessionWindows)
  return {
    accountId: form.accountId,
    name: form.name.trim() || null,
    pair: form.pair.trim(),
    direction: form.direction || null,
    entryTimeUtc: at,
    captureTimezone: timeZone,
    assetClass: form.assetClass || null,
    tradeType: form.tradeType || null,
    marketSession: where.session,
    followedChecklist: form.followedPlan === '' ? null : form.followedPlan === 'true',
    entryPrice: num(form.entryPrice),
    stopLoss: num(form.stopLoss),
    takeProfit: num(form.takeProfit),
    lotSize: num(form.lotSize),
    plannedR: num(form.plannedR),
    grade: form.grade || null,
    notes: form.notes.trim() || null,
    screenshots: form.screenshots,
    brokerPositionId: form.brokerPositionId.trim() || null,
    brokerAccountId: account?.brokerAccountNumber ?? null,
    technicalSetup: form.technicalSetup || null,
    ...Object.fromEntries(CHIP_LIST_FIELDS.map(k => [k, form[k]])),
    revengeTrade: form.revengeTrade === '' ? null : form.revengeTrade === 'true',
    ...(closed ? resultPayload(form, timeZone) : {}),
  }
}

// The result side: the exit (one price, or partials whose average the server
// works out), when, fees, P&L, add-ons, MAE/MFE and why it was exited.
export function resultPayload(form, timeZone) {
  const partials = hasPartials(form)
  return {
    exitPrice: partials ? null : num(form.exitPrice),
    partialExits: partials ? legsPayload(form.partialExits, exitDay(form), timeZone) : null,
    addOns: typedLegs(form.addOns).length ? legsPayload(form.addOns, form.date, timeZone) : null,
    exitTimeUtc: exitInstant(form, timeZone),
    fees: num(form.fees),
    pnl: num(form.pnl),
    mae: num(form.mae),
    mfe: num(form.mfe),
    exitReason: form.exitReason.trim() || null,
  }
}

// How much of a form is filled in, for the draft list.
export function filledCount(form) {
  const skip = new Set(['date', 'entryTime', 'assetClass', 'accountId', 'closedOtherDay', 'exitDate', 'exitTime'])
  return Object.entries(form).filter(([k, v]) => !skip.has(k) && (Array.isArray(v) ? v.length > 0 : v !== '' && v != null && v !== false)).length
}
