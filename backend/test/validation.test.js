// The Task 5 validation rules, one test per acceptance criterion.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateStageA, validateStageB } from '../src/domain/validation.js'

// A Stage A entry with nothing wrong with it. Each test below breaks exactly
// one thing, so a failure names the rule that broke.
const validStageA = () => ({
  brokerPositionId: '123456789',
  brokerAccountId: 'CT-4471',
  brokerPlatform: 'cTrader',
  pair: 'XAUUSD.pro',
  direction: 'long',
  entryTimeUtc: new Date('2026-08-01T13:30:00Z'),
  captureTimezone: 'America/Chicago',
  entryPrice: 2350,
  stopLoss: 2345,
  takeProfit: 2365,
  lotSize: 0.5,
  technicalSetup: 'Break & retest',
  emotionalState: 'Calm',
  followedChecklist: true,
  fullPort: false,
  notes: 'Swept the Asia high, waited for the retest.',
})

const fieldsWithErrors = (errors) => errors.map(e => e.field)

test('a well-formed Stage A entry is accepted', () => {
  assert.deepEqual(validateStageA(validStageA()), [])
})

// --- What is required now ---------------------------------------------------
//
// Symbol, direction, entry, size and the entry time. Everything else is
// optional: a missing stop, setup or position ID is flagged on the trade
// (dataQuality.js), not refused. What is given must still make sense.

test('the position ID and broker account are optional — the import fills the ID in later', () => {
  const { brokerPositionId: _p, brokerAccountId: _a, ...withoutIds } = validStageA()
  assert.deepEqual(validateStageA(withoutIds), [])
})

test('a platform that is given must be a known one', () => {
  const errors = validateStageA({ ...validStageA(), brokerPlatform: 'Tradovate' })
  assert.ok(fieldsWithErrors(errors).includes('brokerPlatform'))
})

test('setup and emotional state are optional; a revenge trade keeps its setup', () => {
  const { technicalSetup: _t, emotionalState: _e, ...withoutAxes } = validStageA()
  assert.deepEqual(validateStageA(withoutAxes), [])
  assert.deepEqual(validateStageA({ ...validStageA(), technicalSetup: 'Break & retest', emotionalState: 'Revenge' }), [])
})

test("a setup is any short label from the trader's own chips; the old single emotion keeps its list", () => {
  assert.deepEqual(validateStageA({ ...validStageA(), technicalSetup: 'Silver bullet' }), [])
  assert.ok(fieldsWithErrors(validateStageA({ ...validStageA(), technicalSetup: 'x'.repeat(81) })).includes('technicalSetup'))
  assert.ok(fieldsWithErrors(validateStageA({ ...validStageA(), emotionalState: 'Bored' })).includes('emotionalState'))
})

test('a yes/no left unanswered stays unanswered; one that is sent must be a real answer', () => {
  const { followedChecklist: _f, fullPort: _p, ...unanswered } = validStageA()
  assert.deepEqual(validateStageA(unanswered), [])
  assert.ok(fieldsWithErrors(validateStageA({ ...validStageA(), followedChecklist: 'yes' })).includes('followedChecklist'))
  assert.deepEqual(validateStageA({ ...validStageA(), followedChecklist: false, fullPort: false }), [])
})

test('the new fields take only their own values', () => {
  const bad = validateStageA({ ...validStageA(), assetClass: 'bonds', tradeType: 'position', marketSession: 'tokyo', plannedR: -1 })
  for (const f of ['assetClass', 'tradeType', 'marketSession', 'plannedR']) assert.ok(fieldsWithErrors(bad).includes(f), f)
  assert.deepEqual(validateStageA({ ...validStageA(), assetClass: 'futures', tradeType: 'scalp', marketSession: 'ny_am', plannedR: 2 }), [])
})

test('futures symbols as platforms write them are accepted', () => {
  for (const pair of ['ES', 'NQ', 'MNQZ6', '/MNQZ6', 'MNQ 12-26', 'MNQ1!', 'XAUUSD.pro']) {
    assert.deepEqual(validateStageA({ ...validStageA(), pair }), [], pair)
  }
})

// --- Task 5: the numbers ------------------------------------------------------

test('Task 5 rule 1: lotSize must be > 0, including the v1 negatives', () => {
  for (const lotSize of [-16.83, -0.5, 0]) {
    const errors = validateStageA({ ...validStageA(), lotSize })
    assert.ok(fieldsWithErrors(errors).includes('lotSize'), `expected lotSize ${lotSize} to be rejected`)
    assert.match(errors.find(e => e.field === 'lotSize').message, /greater than 0/)
  }
})

test('a stop is optional, and must be a price above 0 when given', () => {
  assert.deepEqual(validateStageA({ ...validStageA(), stopLoss: null }), [])
  const negative = validateStageA({ ...validStageA(), stopLoss: -1 })
  assert.match(negative.find(e => e.field === 'stopLoss').message, /greater than 0/)
})

test('a stop on the wrong side of entry is warned about and flagged, not refused', () => {
  assert.deepEqual(validateStageA({ ...validStageA(), direction: 'long', entryPrice: 2350, stopLoss: 2360 }), [])
  assert.deepEqual(validateStageA({ ...validStageA(), direction: 'short', entryPrice: 2350, stopLoss: 2340 }), [])
})

test('Task 5: entryPrice is required', () => {
  const errors = validateStageA({ ...validStageA(), entryPrice: null })
  assert.match(errors.find(e => e.field === 'entryPrice').message, /required/i)
})

test('Task 5 rule 5: exitTime must be at or after entryTime', () => {
  const existing = { ...validStageA(), entryTimeUtc: new Date('2026-08-01T13:30:00Z') }
  const errors = validateStageB(
    { exitTimeUtc: new Date('2026-08-01T12:00:00Z'), exitPrice: 2360, pnl: 500 },
    existing
  )
  assert.match(errors.find(e => e.field === 'exitTimeUtc').message, /at or after entry time/i)

  const sameInstant = validateStageB(
    { exitTimeUtc: new Date('2026-08-01T13:30:00Z'), exitPrice: 2360, pnl: 500 },
    existing
  )
  assert.deepEqual(sameInstant, [], 'an exit at the entry instant is allowed')
})

test('Task 5 rule 6: pnl sign must agree with the price move', () => {
  const existing = { ...validStageA(), direction: 'long', entryPrice: 2350 }

  // Long, exited higher, but claims a loss.
  const wrong = validateStageB(
    { exitTimeUtc: new Date('2026-08-01T14:00:00Z'), exitPrice: 2360, pnl: -500 },
    existing
  )
  assert.match(wrong.find(e => e.field === 'pnl').message, /disagrees with the price move/i)

  // Same trade, consistent sign.
  const right = validateStageB(
    { exitTimeUtc: new Date('2026-08-01T14:00:00Z'), exitPrice: 2360, pnl: 500 },
    existing
  )
  assert.deepEqual(right, [])
})

test('Task 5 rule 6: a scratch exit imposes no constraint, because fees decide the sign', () => {
  const existing = { ...validStageA(), direction: 'long', entryPrice: 2350 }
  const errors = validateStageB(
    { exitTimeUtc: new Date('2026-08-01T14:00:00Z'), exitPrice: 2350, pnl: -8 },
    existing
  )
  assert.deepEqual(errors, [])
})

// --- Task 6: timestamps and instruments ------------------------------------

test('Task 6: "Other" is rejected as an instrument', () => {
  const errors = validateStageA({ ...validStageA(), pair: 'Other' })
  assert.match(errors.find(e => e.field === 'pair').message, /not an instrument/i)
})

test('Task 6: the broker\'s exact symbol string is accepted', () => {
  for (const pair of ['XAUUSD.pro', 'NAS100.pro', 'EURUSD', 'US30_i']) {
    assert.deepEqual(validateStageA({ ...validStageA(), pair }), [], `expected "${pair}" to be accepted`)
  }
})

test('Task 6: captureTimezone must be a real IANA zone', () => {
  // "CST" is US Central in Chicago and China Standard in Shanghai. Intl accepts
  // it; Task 6 must not, or the field reintroduces the ambiguity it exists to
  // remove.
  for (const ambiguous of ['CST', 'EST', 'GMT+2', 'Chicago', '']) {
    const errors = validateStageA({ ...validStageA(), captureTimezone: ambiguous })
    assert.ok(
      fieldsWithErrors(errors).includes('captureTimezone'),
      `expected "${ambiguous}" to be rejected as a capture timezone`
    )
  }

  for (const zone of ['Europe/London', 'America/Chicago', 'Asia/Kolkata', 'UTC']) {
    assert.deepEqual(
      validateStageA({ ...validStageA(), captureTimezone: zone }), [],
      `expected "${zone}" to be accepted`
    )
  }
})

test('Task 6: an entry time is required', () => {
  const errors = validateStageA({ ...validStageA(), entryTimeUtc: null })
  assert.match(errors.find(e => e.field === 'entryTimeUtc').message, /required/)
})

test('every rule reports its own field, so the form can mark them individually', () => {
  const errors = validateStageA({})
  const fields = new Set(fieldsWithErrors(errors))
  for (const expected of ['pair', 'direction', 'entryTimeUtc', 'entryPrice', 'lotSize']) {
    assert.ok(fields.has(expected), `expected an error for ${expected}`)
  }
  assert.equal(fields.size, 5, `only the five required fields: ${[...fields]}`)
  assert.ok(errors.every(e => e.message.length > 0))
})
