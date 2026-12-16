// Browser copy of backend/src/domain/tradingDay.js: the trading day rolls over
// at 5 pm Chicago, and sessions are read off the Chicago clock. Times are
// shown in the trader's own zone; only the date a trade is filed under, and
// its session, follow the market.

export const TRADING_DAY_ZONE = 'America/Chicago'
export const TRADING_DAY_ROLLOVER_HOUR = 17

const chicago = new Intl.DateTimeFormat('en-CA', {
  timeZone: TRADING_DAY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function chicagoClock(instant) {
  const p = Object.fromEntries(chicago.formatToParts(new Date(instant)).map(x => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

function nextDay(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

export function tradingDay(instant) {
  const { date, minutes } = chicagoClock(instant)
  return minutes >= TRADING_DAY_ROLLOVER_HOUR * 60 ? nextDay(date) : date
}

export const SESSIONS = [
  { value: 'asia', label: 'Asia' },
  { value: 'london', label: 'London' },
  { value: 'ny_am', label: 'NY AM' },
  { value: 'ny_pm', label: 'NY PM' },
  { value: 'none', label: 'No session' },
]
export const sessionName = (v) => SESSIONS.find(s => s.value === v)?.label ?? null

export const DEFAULT_SESSION_WINDOWS = {
  asia: { start: '19:00', end: '23:00' },
  london: { start: '01:00', end: '04:00' },
  ny_am: { start: '08:30', end: '11:00' },
  ny_pm: { start: '12:30', end: '15:00' },
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const toMinutes = (hhmm) => { const m = HHMM.exec(hhmm ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null }

export function effectiveWindows(saved) {
  const out = {}
  for (const [key, def] of Object.entries(DEFAULT_SESSION_WINDOWS)) {
    const w = saved?.[key]
    out[key] = w && toMinutes(w.start) != null && toMinutes(w.end) != null && w.start !== w.end ? { start: w.start, end: w.end } : def
  }
  return out
}

export function sessionFor(instant, saved = null) {
  const { minutes } = chicagoClock(instant)
  for (const [key, w] of Object.entries(effectiveWindows(saved))) {
    const s = toMinutes(w.start), e = toMinutes(w.end)
    const inside = s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e
    if (inside) return key
  }
  return 'none'
}
