// The wire shape of a trade. Derived values are attached here — once, at the
// boundary — so no client has to reimplement outcome or R-multiple logic and
// then disagree with the server about it.

import {
  computeOutcome,
  computeRMultiple,
  computeJournalingLagMinutes,
  computeWasAmended,
  effectiveRiskDollars,
} from './derived.js'
import { tradeFigures } from './tradeMath.js'

export function serializeTrade(trade) {
  if (!trade) return trade

  // `riskDollars` on the row is the legacy v1 user-entered column and is not
  // part of the API surface; the computed value takes its name.
  const { riskDollars: _legacyRiskDollars, ...stored } = trade
  const figures = trade.schemaVersion === 1 ? null : tradeFigures(trade)
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

  return {
    ...stored,
    // pnl is net of fees; gross is before them. The average move in points
    // is over the whole position, partial exits and add-ons included.
    grossPnl: isNum(trade.pnl) ? Math.round((trade.pnl + (isNum(trade.fees) ? trade.fees : 0)) * 100) / 100 : null,
    points: figures?.points ?? null,
    outcome: computeOutcome(trade.pnl),
    riskDollars: effectiveRiskDollars(trade),
    rMultiple: computeRMultiple(trade),
    journalingLagMinutes: computeJournalingLagMinutes(trade),
    wasAmended: computeWasAmended(trade),
    // Always present, even on payloads that keep the images themselves. The
    // list strips `screenshots` and the client merges mutation responses into
    // that same list, so a row's count must not depend on which endpoint it
    // came from.
    screenshotCount: trade.screenshots?.length ?? 0,
  }
}

export function serializeTrades(trades) {
  return trades.map(serializeTrade)
}
