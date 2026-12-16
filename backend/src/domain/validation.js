// Every rule that decides whether a trade is allowed into the journal.
//
// Design note: this module returns a list of `{ field, message }` rather than
// throwing on the first problem, so the entry form can show everything wrong at
// once instead of making the user resubmit six times.

import {
  ASSET_CLASSES,
  BROKER_PLATFORMS,
  DIRECTIONS,
  EMOTIONAL_STATES,
  GRADES,
  TRADE_TYPES,
} from './tradeSchema.js'
import { TRADE_SESSIONS } from './tradingDay.js'
import { computeOutcome } from './derived.js'
import { positionLegs, tradeFigures } from './tradeMath.js'

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const isFilledString = (v) => typeof v === 'string' && v.trim().length > 0

// --- helpers ---------------------------------------------------------------

function parseTimestamp(value) {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

// An IANA zone name is validated by asking the platform to use it — there is no
// static list worth shipping, and `Intl` already knows the real one.
//
// But `Intl` alone is too permissive for Task 6: it also accepts legacy
// abbreviations like "CST", which is US Central in Chicago and China Standard
// in Shanghai. Accepting one would reintroduce exactly the ambiguity this field
// exists to remove, so the Area/Location form is required. "UTC" is the one
// bare name allowed, because it is the one that cannot be ambiguous.
const IANA_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$/

function isValidIanaTimezone(tz) {
  if (!isFilledString(tz)) return false
  const zone = tz.trim()
  if (zone !== 'UTC' && !IANA_ZONE_PATTERN.test(zone)) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

// Task 6: `Other` is not an instrument. What we want is the broker's exact
// symbol string, so it joins to execution data without a mapping table.
// Futures roots are as short as two letters (ES, NQ, GC) and some platforms
// prefix a slash or write a space before the month ("/MNQZ6", "MNQ 12-26").
const SYMBOL_PATTERN = /^\/?[A-Za-z0-9]{1,12}(!|[._ -][A-Za-z0-9-]{1,8})?$/

// --- Stage A: everything knowable before or at entry ------------------------
//
// Required: the instrument, the direction, the entry price, the size and when
// it was entered (the form always sends a time; it defaults to now). The
// account is required too, but it is app bookkeeping and is checked by the
// route. Everything else is optional — a missing stop, setup or position ID is
// recorded as missing (see dataQuality.js) rather than refused, so a trade is
// never kept out of the journal for want of a detail. What is given must make
// sense.

export function validateStageA(input) {
  const errors = []
  const add = (field, message) => errors.push({ field, message })

  if (!isFilledString(input.pair)) {
    add('pair', 'Symbol is required.')
  } else if (input.pair.trim().toLowerCase() === 'other') {
    add('pair', '"Other" is not an instrument. Enter the symbol, e.g. MNQZ6 or XAUUSD.')
  } else if (!SYMBOL_PATTERN.test(input.pair.trim())) {
    add('pair', 'Enter the symbol as your platform writes it, e.g. MNQZ6, NQ, XAUUSD.pro.')
  }

  if (!DIRECTIONS.includes(input.direction)) {
    add('direction', 'Choose Long or Short.')
  }

  if (!parseTimestamp(input.entryTimeUtc)) {
    add('entryTimeUtc', 'Entry date and time are required.')
  }
  if (input.captureTimezone != null && !isValidIanaTimezone(input.captureTimezone)) {
    add('captureTimezone', 'Timezone must be an IANA zone name, e.g. America/Chicago.')
  }

  if (!isNum(input.entryPrice)) {
    add('entryPrice', 'Entry price is required.')
  } else if (input.entryPrice <= 0) {
    add('entryPrice', 'Entry price must be greater than 0.')
  }

  if (!isNum(input.lotSize)) {
    add('lotSize', 'Size is required.')
  } else if (input.lotSize <= 0) {
    add('lotSize', 'Size must be greater than 0.')
  }

  // A stop on the winning side of entry is warned about in the form and
  // flagged on the trade (no R is computed from it); it is not refused.
  if (input.stopLoss != null && (!isNum(input.stopLoss) || input.stopLoss <= 0)) {
    add('stopLoss', 'Stop must be a price greater than 0.')
  }
  if (input.takeProfit != null && (!isNum(input.takeProfit) || input.takeProfit <= 0)) {
    add('takeProfit', 'Target must be a price greater than 0.')
  }

  if (input.brokerPlatform != null && !BROKER_PLATFORMS.includes(input.brokerPlatform)) {
    add('brokerPlatform', `Platform must be one of: ${BROKER_PLATFORMS.join(', ')}.`)
  }
  for (const f of ['brokerPositionId', 'brokerAccountId']) {
    if (input[f] != null && (typeof input[f] !== 'string' || input[f].length > 64)) add(f, 'Keep it under 64 characters.')
  }

  // The setup is one of the trader's own setup chips; any short label.
  if (input.technicalSetup != null && (typeof input.technicalSetup !== 'string' || input.technicalSetup.length > 80)) {
    add('technicalSetup', 'Setup must be a short label.')
  }
  // The single emotional state is the older field, kept for older trades.
  if (input.emotionalState != null && !EMOTIONAL_STATES.includes(input.emotionalState)) {
    add('emotionalState', `Emotional state must be one of: ${EMOTIONAL_STATES.join(', ')}.`)
  }

  // A yes/no that was sent must be a real answer; one not sent stays unanswered.
  for (const f of ['followedChecklist', 'fullPort', 'revengeTrade']) {
    if (input[f] !== undefined && input[f] !== null && typeof input[f] !== 'boolean') add(f, 'Answer yes or no.')
  }

  if (input.assetClass != null && !ASSET_CLASSES.includes(input.assetClass)) add('assetClass', `Asset class must be one of: ${ASSET_CLASSES.join(', ')}.`)
  if (input.tradeType != null && !TRADE_TYPES.includes(input.tradeType)) add('tradeType', `Trade type must be one of: ${TRADE_TYPES.join(', ')}.`)
  if (input.marketSession != null && !TRADE_SESSIONS.includes(input.marketSession)) add('marketSession', 'Pick a session: Asia, London, NY AM, NY PM, or none.')
  if (input.plannedR != null && (!isNum(input.plannedR) || input.plannedR <= 0)) add('plannedR', 'Planned R must be a number above 0.')

  return errors
}

// The parts of a trade that are neither locked nor a result: its name, grade
// and pictures.
export function validateUnlocked(input) {
  const errors = []
  if (input.name != null && (typeof input.name !== 'string' || input.name.length > 80)) errors.push({ field: 'name', message: 'Keep the name under 80 characters.' })
  if (input.grade != null && !GRADES.includes(input.grade)) errors.push({ field: 'grade', message: `Grade must be one of: ${GRADES.join(', ')}.` })
  if (input.screenshots !== undefined) errors.push(...validatePictures(input.screenshots))
  return errors
}

// A picture is an uploaded image (a data URL) or a link to one.
export const MAX_PICTURES = 6
export function validatePictures(list) {
  if (!Array.isArray(list)) return [{ field: 'screenshots', message: 'Pictures must be a list.' }]
  if (list.length > MAX_PICTURES) return [{ field: 'screenshots', message: `At most ${MAX_PICTURES} pictures.` }]
  for (const p of list) {
    const ok = typeof p === 'string' && (p.startsWith('data:image/') ? p.length <= 4_000_000 : /^https:\/\/\S{4,2000}$/.test(p))
    if (!ok) return [{ field: 'screenshots', message: 'A picture must be an image file or an https:// link.' }]
  }
  return []
}

// --- Stage B: everything only knowable after the exit -----------------------

function validateLegs(list, field, label, entryTime) {
  const errors = []
  ;(list ?? []).forEach((leg, i) => {
    if (!isNum(leg.price) || leg.price <= 0) errors.push({ field: `${field}.${i}`, message: `${label} ${i + 1}: price must be greater than 0.` })
    if (!isNum(leg.qty) || leg.qty <= 0) errors.push({ field: `${field}.${i}`, message: `${label} ${i + 1}: size must be greater than 0.` })
    const t = leg.time ? parseTimestamp(leg.time) : null
    if (leg.time && !t) errors.push({ field: `${field}.${i}`, message: `${label} ${i + 1}: that time is not valid.` })
    if (t && entryTime && t.getTime() < entryTime.getTime()) errors.push({ field: `${field}.${i}`, message: `${label} ${i + 1}: cannot be before the entry.` })
  })
  return errors
}

// `existing` supplies the locked Stage A values the close is checked against.
// `requireExitTime` is set when an open trade is closed: the form always has
// a time then. A trade logged already closed may leave it out.
export function validateStageB(input, existing, { requireExitTime = true } = {}) {
  const errors = []
  const add = (field, message) => errors.push({ field, message })
  const trade = { ...existing, ...input }
  const entryTime = parseTimestamp(existing?.entryTimeUtc)

  const exitTime = parseTimestamp(input.exitTimeUtc)
  if (input.exitTimeUtc != null && !exitTime) add('exitTimeUtc', 'Exit time is not a valid time.')
  if (!exitTime && requireExitTime) add('exitTimeUtc', 'Exit time is required to close a trade.')
  if (exitTime && entryTime && exitTime.getTime() < entryTime.getTime()) {
    add('exitTimeUtc', `Exit time must be at or after entry time (entry ${entryTime.toISOString()}, exit ${exitTime.toISOString()}).`)
  }

  errors.push(...validateLegs(trade.addOns, 'addOns', 'Add-on', entryTime))
  errors.push(...validateLegs(trade.partialExits, 'partialExits', 'Partial exit', entryTime))

  const partials = Array.isArray(trade.partialExits) ? trade.partialExits : []
  if (partials.length) {
    const { entries } = positionLegs(trade)
    const inQty = entries.reduce((s, l) => s + l.qty, 0)
    const outQty = partials.reduce((s, l) => s + (isNum(l.qty) ? l.qty : 0), 0)
    if (Math.abs(inQty - outQty) > 1e-9) add('partialExits', `The exits add up to ${outQty} but the position was ${inQty}. They must match to close it.`)
  } else if (!isNum(input.exitPrice)) {
    add('exitPrice', 'Exit price is required to close a trade.')
  } else if (input.exitPrice <= 0) {
    add('exitPrice', 'Exit price must be greater than 0.')
  }

  if (input.fees != null && (!isNum(input.fees) || input.fees < 0)) add('fees', 'Fees must be 0 or more.')
  for (const f of ['mae', 'mfe']) {
    if (input[f] != null && (!isNum(input[f]) || input[f] < 0)) add(f, `${f.toUpperCase()} is a dollar amount, 0 or more.`)
  }
  if (input.exitReason != null && (typeof input.exitReason !== 'string' || input.exitReason.length > 200)) add('exitReason', 'Keep the exit reason under 200 characters.')

  // P&L is worked out from the fills when the instrument's value per point is
  // known; otherwise it has to be given.
  const figures = tradeFigures(trade)
  if (input.pnl == null && figures.netPnl == null && !errors.length) {
    add('pnl', 'P&L is required for this symbol — its value per point is not known, so it cannot be worked out.')
  } else if (input.pnl != null && !isNum(input.pnl)) {
    add('pnl', 'P&L must be a number.')
  }

  // The sign of the result before fees has to agree with the direction the
  // price went. A long that exited above entry cannot have lost money before
  // costs; fees alone can turn a small winner into a small loss. A zero move
  // imposes no constraint.
  if (isNum(input.pnl) && figures.points != null) {
    const gross = input.pnl + (isNum(input.fees) ? input.fees : 0)
    const priceOutcome = computeOutcome(figures.points)
    const pnlOutcome = computeOutcome(gross)
    if (priceOutcome !== 'Break-even' && pnlOutcome !== 'Break-even' && pnlOutcome !== priceOutcome) {
      add('pnl', `P&L sign disagrees with the price move: a ${existing.direction} from ${figures.avgEntry} to ${figures.avgExit} is a ${priceOutcome.toLowerCase()} before fees, but P&L of ${input.pnl} says otherwise.`)
    }
  }

  return errors
}

// --- amendments -------------------------------------------------------------

// An amendment re-runs the full Stage A rule set against the merged result, so
// a trade cannot be edited into a state it could never have been created in.
export function validateAmendment(merged) {
  return validateStageA(merged)
}

export function formatErrors(errors) {
  return errors.map(e => `${e.field}: ${e.message}`).join(' ')
}
