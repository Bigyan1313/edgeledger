// Which trades the dashboard's numbers are computed over: some accounts or
// all of them, over a period. A trade belongs to the trading day it was
// entered on — which rolls over at 5 pm Chicago, so an Asia trade counts
// toward the next day — the same day the P&L calendar puts it on.

import { tradingDay } from './tradingDay.js'

export const PERIODS = [
  { value: 'all', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom dates' },
]

// The key used for trades logged with no account.
export const NO_ACCOUNT = 'none'

export const DEFAULT_FILTER = { accounts: [], period: 'all', from: '', to: '' }

// YYYY-MM-DD of an instant in a zone. en-CA writes dates in that order.
export function localDay(instant, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(instant))
}

// Arithmetic on the date itself, never by adding hours to an instant.
function shift(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// The first and last day of a period, inclusive; null means unbounded. Weeks
// start on Monday, as trading weeks do.
export function periodRange(period, today, custom = {}) {
  switch (period) {
    case 'today': return { from: today, to: today }
    case 'week': {
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay()
      return { from: shift(today, -((dow + 6) % 7)), to: today }
    }
    case 'month': return { from: `${today.slice(0, 7)}-01`, to: today }
    case '30d': return { from: shift(today, -29), to: today }
    case '90d': return { from: shift(today, -89), to: today }
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today }
    case 'custom': {
      const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '')
      const from = ok(custom.from) ? custom.from : null
      const to = ok(custom.to) ? custom.to : null
      // Dates typed the wrong way round mean the same span.
      return from && to && from > to ? { from: to, to: from } : { from, to }
    }
    default: return { from: null, to: null }
  }
}

// `accounts` is a list of account ids, plus NO_ACCOUNT; empty means all.
export function filterTrades(trades, filter, { today } = {}) {
  const chosen = new Set((filter.accounts ?? []).map(String))
  const { from, to } = periodRange(filter.period, today ?? tradingDay(Date.now()), filter)
  return trades.filter(t => {
    if (chosen.size && !chosen.has(t.accountId == null ? NO_ACCOUNT : String(t.accountId))) return false
    if (!from && !to) return true
    const day = tradingDay(t.entryTimeUtc)
    return (!from || day >= from) && (!to || day <= to)
  })
}

// A short description of the filter, for the line above the numbers.
export function describeFilter(filter, accounts) {
  const names = (filter.accounts ?? []).map(id => (id === NO_ACCOUNT ? 'No account' : accounts.find(a => String(a.id) === String(id))?.name)).filter(Boolean)
  const who = names.length ? names.join(', ') : 'All accounts'
  if (filter.period === 'custom') {
    const { from, to } = periodRange('custom', '', filter)
    const span = from && to ? `${from} to ${to}` : from ? `from ${from}` : to ? `up to ${to}` : 'all time'
    return `${who} · ${span}`
  }
  return `${who} · ${PERIODS.find(p => p.value === filter.period)?.label ?? 'All time'}`
}
