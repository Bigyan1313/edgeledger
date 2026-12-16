import { CalendarOff } from 'lucide-react'
import { Card, Field, Choice } from './ui.jsx'
import { inputCls } from './styles.js'
import { NO_TRADE_OUTCOMES } from '../../api/noTradeDays.js'

const dayLabel = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })

// A day without a trade, on purpose: the rules held and nothing qualified, a
// valid setup was missed, or it was a day off. Dated by the trading day.
export default function NoTradeDayFields({ value, set, errors, status }) {
  return (
    <Card title={<span className="inline-flex items-center gap-2"><CalendarOff size={15} strokeWidth={2} className="text-violet-soft" />No trade day</span>}>
      <Field label="Date" hint="the trading day" error={errors.date}>
        <input type="date" value={value.date} max={status?.today} onChange={e => set('date', e.target.value)} aria-label="No trade day date"
          className={`${inputCls(errors.date)} [color-scheme:dark] sm:max-w-xs`} />
      </Field>
      {status?.loading && <p className="text-xs text-muted">Checking {dayLabel(value.date)}…</p>}
      {status && !status.loading && status.record && (
        <p className="text-xs text-violet-soft">{dayLabel(value.date)} is already recorded — saving updates it.</p>
      )}
      {status && !status.loading && status.tradesLogged > 0 && !status.record && (
        <p className="text-xs text-warn">{status.tradesLogged} trade{status.tradesLogged === 1 ? ' is' : 's are'} logged on {dayLabel(value.date)}, so it cannot be a no-trade day.</p>
      )}
      <Field label="How was it?" required error={errors.outcome}>
        <Choice label="How was it?" size="lg" options={NO_TRADE_OUTCOMES} value={value.outcome} onChange={v => set('outcome', v)} error={errors.outcome}
          tone={v => ({ followed_rules: 'border-gain/60 bg-gain-bg text-gain', missed_trade: 'border-warn/60 bg-warn-bg text-warn', day_off: 'border-line-soft bg-surface-3 text-bright' }[v])} />
      </Field>
      <Field label="Notes" error={errors.notes}>
        <textarea rows={4} value={value.notes} onChange={e => set('notes', e.target.value)} aria-label="No trade day notes"
          placeholder="Why no trade? Market conditions, no valid setup, personal reasons…" className={inputCls(errors.notes)} />
      </Field>
    </Card>
  )
}
