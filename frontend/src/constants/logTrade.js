// The vocabulary of the Log Trade screen. The server holds the same lists
// (backend/src/domain/tradeSchema.js) and revalidates everything.

import { TECHNICAL_SETUPS } from './trade.js'

export const ASSET_CLASSES = [
  { value: 'futures', label: 'Futures' },
  { value: 'forex', label: 'Forex' },
  { value: 'cfd', label: 'CFD' },
  { value: 'stocks', label: 'Stocks' },
  { value: 'options', label: 'Options' },
  { value: 'crypto', label: 'Crypto' },
]

export const TRADE_TYPES = [
  { value: 'scalp', label: 'Scalp' },
  { value: 'day', label: 'Day' },
  { value: 'swing', label: 'Swing' },
]

export const GRADES = ['A+', 'A', 'B', 'C', 'F']

// The chips each group starts with. A trader's own lists, saved to their
// account, replace these group by group.
export const DEFAULT_CHIPS = {
  setups: TECHNICAL_SETUPS,
  liquidityTargets: ['Liquidity sweep', 'Equal highs', 'Equal lows', 'Session liquidity', 'Major high', 'Major low'],
  confluences: ['FVG', 'Order block', 'Breaker', 'Equilibrium', 'Imbalance', 'Liquidity sweep'],
  confirmations: ['iFVG', 'Market structure shift', 'Retest', 'Rejection'],
  bonusConfluences: ['SMT', 'CISD', 'Displacement'],
  emotionsPositive: ['Patient', 'Disciplined', 'Focused', 'Calm', 'Confident', 'Rule-following', 'Selective', 'Prepared'],
  emotionsNegative: ['FOMO', 'Revenge', 'Overconfident', 'Impatient', 'Fearful', 'Greedy', 'Distracted', 'Frustrated', 'Anxious'],
  // Written by the trader: the reasons they actually exit for.
  exitReasons: [],
}

export const chipsFor = (profile, group) => profile?.chipOptions?.[group] ?? DEFAULT_CHIPS[group] ?? []

// A picture is an uploaded image or an https link to one.
export const MAX_PICTURES = 6
