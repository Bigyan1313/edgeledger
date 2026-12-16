// Prop firms offered when creating or editing an account. Suggestions only:
// any name can be typed.
export const PROP_FIRMS = [
  // Futures
  'Lucid Trading', 'Tradeify', 'Topstep', 'Apex', 'Take Profit Trader', 'My Funded Futures',
  // Forex / CFD
  'FTMO', 'FundedNext', 'The Funded Trader', 'MyFundedFX', 'E8 Markets', 'FunderPro', 'Alpha Capital',
  'Other',
]

// Blown or no longer used: hidden from the pickers and the day's plan, never
// deleted — the trades stay in History and the stats.
export const isHiddenAccount = (a) => a?.status === 'blown' || a?.status === 'inactive'
