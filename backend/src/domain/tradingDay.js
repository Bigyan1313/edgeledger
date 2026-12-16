// Which trading day, and which session, a moment belongs to.
//
// Futures trade from 5:00 pm Chicago to 4:00 pm the next afternoon, and the
// exchange dates a session by the day it ends. So the day rolls over at 5 pm
// Chicago: a trade at 7 pm on Monday, in the Asia session, belongs to
// Tuesday, and New York's morning and afternoon stay on their own day. Plans,
// the trade limit, the import's rule check and the stats all use this one
// definition. Times are still shown in the trader's own zone; only the date a
// trade is filed under follows the market.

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

// YYYY-MM-DD of the trading day an instant falls in.
export function tradingDay(instant) {
  const { date, minutes } = chicagoClock(instant)
  return minutes >= TRADING_DAY_ROLLOVER_HOUR * 60 ? nextDay(date) : date
}

// --- sessions --------------------------------------------------------------

export const TRADE_SESSIONS = ['asia', 'london', 'ny_am', 'ny_pm', 'none']

// Chicago time, start inclusive, end exclusive. The trader can change these
// in their profile; a window may run past midnight.
export const DEFAULT_SESSION_WINDOWS = {
  asia: { start: '19:00', end: '23:00' },
  london: { start: '01:00', end: '04:00' },
  ny_am: { start: '08:30', end: '11:00' },
  ny_pm: { start: '12:30', end: '15:00' },
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const toMinutes = (hhmm) => { const m = HHMM.exec(hhmm); return m ? Number(m[1]) * 60 + Number(m[2]) : null }

// The trader's windows, each one falling back to the default if unset or
// unreadable — a half-edited setting never leaves a session undetectable.
export function effectiveWindows(saved) {
  const out = {}
  for (const [key, def] of Object.entries(DEFAULT_SESSION_WINDOWS)) {
    const w = saved?.[key]
    out[key] = w && toMinutes(w.start) != null && toMinutes(w.end) != null && w.start !== w.end ? { start: w.start, end: w.end } : def
  }
  return out
}

// The session an entry time falls in, or 'none' outside every window.
export function sessionFor(instant, saved = null) {
  const { minutes } = chicagoClock(instant)
  for (const [key, w] of Object.entries(effectiveWindows(saved))) {
    const s = toMinutes(w.start), e = toMinutes(w.end)
    const inside = s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e
    if (inside) return key
  }
  return 'none'
}

export function validateSessionWindows(value) {
  if (value === null) return []
  if (typeof value !== 'object' || Array.isArray(value)) return [{ field: 'sessionWindows', message: 'Session windows must be an object.' }]
  const errors = []
  for (const [key, w] of Object.entries(value)) {
    if (!DEFAULT_SESSION_WINDOWS[key]) { errors.push({ field: 'sessionWindows', message: `Unknown session "${key}".` }); continue }
    if (toMinutes(w?.start) == null || toMinutes(w?.end) == null) errors.push({ field: `sessionWindows.${key}`, message: 'Use HH:MM, 24-hour, Chicago time.' })
    else if (w.start === w.end) errors.push({ field: `sessionWindows.${key}`, message: 'Start and end cannot be the same time.' })
  }
  return errors
}
