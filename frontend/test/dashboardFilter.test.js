// The dashboard filter: which trades the numbers are computed over.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { periodRange, filterTrades, describeFilter, NO_ACCOUNT } from '../src/utils/dashboardFilter.js'

const TODAY = '2026-12-16' // a Wednesday
const trade = (id, accountId, entry) => ({ id, accountId, entryTimeUtc: entry })
const TRADES = [
  trade(1, 7, '2026-12-16T14:40:00Z'),
  trade(2, 8, '2026-12-14T14:40:00Z'), // Monday
  trade(3, 7, '2026-12-13T14:40:00Z'), // Sunday, last week
  trade(4, 9, '2026-11-20T14:40:00Z'),
  trade(5, null, '2026-01-05T14:40:00Z'),
  trade(6, 7, '2025-12-31T14:40:00Z'),
]
const ids = (f) => filterTrades(TRADES, { accounts: [], period: 'all', ...f }, { today: TODAY }).map(t => t.id)

test('periods are calendar spans ending today; weeks start on Monday', () => {
  assert.deepEqual(periodRange('today', TODAY), { from: TODAY, to: TODAY })
  assert.deepEqual(periodRange('week', TODAY), { from: '2026-12-14', to: TODAY })
  assert.deepEqual(periodRange('week', '2026-12-14'), { from: '2026-12-14', to: '2026-12-14' })
  assert.deepEqual(periodRange('week', '2026-12-20'), { from: '2026-12-14', to: '2026-12-20' }, 'Sunday closes the week')
  assert.deepEqual(periodRange('month', TODAY), { from: '2026-12-01', to: TODAY })
  assert.deepEqual(periodRange('30d', TODAY), { from: '2026-11-17', to: TODAY })
  assert.deepEqual(periodRange('year', TODAY), { from: '2026-01-01', to: TODAY })
  assert.deepEqual(periodRange('all', TODAY), { from: null, to: null })
})

test('custom dates in either order mean the same span; a missing end is open', () => {
  assert.deepEqual(periodRange('custom', TODAY, { from: '2026-12-10', to: '2026-12-01' }), { from: '2026-12-01', to: '2026-12-10' })
  assert.deepEqual(periodRange('custom', TODAY, { from: '2026-12-01', to: '' }), { from: '2026-12-01', to: null })
})

test('all accounts and all time is every trade', () => {
  assert.deepEqual(ids({}), [1, 2, 3, 4, 5, 6])
})

test('one account, or several', () => {
  assert.deepEqual(ids({ accounts: [7] }), [1, 3, 6])
  assert.deepEqual(ids({ accounts: ['7', '8'] }), [1, 2, 3, 6])
  assert.deepEqual(ids({ accounts: [NO_ACCOUNT] }), [5])
})

test('accounts and period together', () => {
  assert.deepEqual(ids({ accounts: [7], period: 'week' }), [1])
  assert.deepEqual(ids({ period: 'month' }), [1, 2, 3])
  assert.deepEqual(ids({ period: 'year' }), [1, 2, 3, 4, 5])
  assert.deepEqual(ids({ period: 'custom', from: '2026-11-01', to: '2026-11-30' }), [4])
})

test("a trade's day is its trading day: from 5 pm Chicago it counts toward tomorrow", () => {
  const f = { accounts: [], period: 'today' }
  // 4:30 pm Chicago on the 16th is still the 16th; 7:00 pm is the 17th's Asia session.
  assert.equal(filterTrades([trade(1, 7, '2026-12-16T22:30:00Z')], f, { today: TODAY }).length, 1)
  assert.equal(filterTrades([trade(1, 7, '2026-12-17T01:00:00Z')], f, { today: TODAY }).length, 0)
  assert.equal(filterTrades([trade(1, 7, '2026-12-17T01:00:00Z')], f, { today: '2026-12-17' }).length, 1)
})

test('the description names what is shown', () => {
  const accounts = [{ id: 7, name: 'Lucid 50K' }, { id: 8, name: 'Tradeify 50K' }]
  assert.equal(describeFilter({ accounts: [], period: 'all' }, accounts), 'All accounts · All time')
  assert.equal(describeFilter({ accounts: [7, 8], period: 'month' }, accounts), 'Lucid 50K, Tradeify 50K · This month')
  assert.equal(describeFilter({ accounts: [], period: 'custom', from: '2026-12-01', to: '2026-12-10' }, accounts), 'All accounts · 2026-12-01 to 2026-12-10')
})
