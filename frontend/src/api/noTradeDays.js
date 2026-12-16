import { request } from './client.js'

// Days with no trade, recorded on purpose — one per trading day.
export const noTradeDaysApi = {
  list: () => request('/no-trade-days'),
  day: (date) => request(`/no-trade-days/${date}`),
  create: (data) => request('/no-trade-days', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) => request(`/no-trade-days/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
}

export const NO_TRADE_OUTCOMES = [
  { value: 'followed_rules', label: '✓ Followed rules' },
  { value: 'missed_trade', label: '✕ Missed trade' },
  { value: 'day_off', label: 'Day off' },
]
