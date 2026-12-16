import { ArrowDownRight, ArrowUpRight, Clock, TriangleAlert } from 'lucide-react'
import { Card, Field, Choice, Readout } from './ui.jsx'
import { inputCls } from './styles.js'
import { ASSET_CLASSES, TRADE_TYPES, GRADES } from '../../constants/logTrade.js'
import { SESSIONS, sessionName } from '../../utils/tradingDay.js'
import { money } from '../../utils/money.js'

const SYMBOLS = ['MNQ', 'NQ', 'MES', 'ES', 'MGC', 'GC', 'MCL', 'CL', 'XAUUSD', 'NAS100', 'EURUSD']

const directionTone = (v) => (v === 'long' ? 'border-gain/60 bg-gain-bg text-gain' : 'border-loss/60 bg-loss-bg text-loss')
const gradeTone = (g) => ({
  'A+': 'border-gain/70 bg-gain/25 text-bright', A: 'border-gain/60 bg-gain-bg text-gain', B: 'border-line-soft bg-surface-3 text-bright',
  C: 'border-warn/60 bg-warn-bg text-warn', F: 'border-loss/60 bg-loss-bg text-loss',
}[g])
const signed = (n) => (n == null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n))}`)
const dayLabel = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

// --- what the trade was ----------------------------------------------------------

export function TradeInfoCard({ form, set, errors, accounts, where, onGoAccounts, exact = false, allowCloseDate = true }) {
  const account = accounts.find(a => a.id === form.accountId)
  return (
    <Card title="Trade info">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Symbol" required error={errors.pair}>
          <input value={form.pair} onChange={e => set('pair', e.target.value.toUpperCase())} list="lt-symbols" autoCapitalize="characters"
            placeholder="MNQ, ES, MGCZ6…" aria-label="Symbol" className={inputCls(errors.pair)} />
          <datalist id="lt-symbols">{SYMBOLS.map(s => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Date" error={errors.entryTimeUtc}>
          <input type="date" value={form.date} onChange={e => set('date', e.target.value)} aria-label="Date"
            className={`${inputCls(errors.entryTimeUtc)} [color-scheme:dark]`} />
        </Field>
        <Field label="Asset class" error={errors.assetClass}>
          <select value={form.assetClass} onChange={e => set('assetClass', e.target.value)} aria-label="Asset class" className={inputCls(errors.assetClass)}>
            {ASSET_CLASSES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </Field>
        <Field label="Trade type" error={errors.tradeType}>
          <Choice label="Trade type" options={TRADE_TYPES} value={form.tradeType} onChange={v => set('tradeType', v)} />
        </Field>
      </div>

      <Field label="Direction" required error={errors.direction}>
        <Choice label="Direction" size="lg" tone={directionTone} error={errors.direction} value={form.direction} onChange={v => set('direction', v)}
          options={[
            { value: 'long', label: <span className="inline-flex items-center gap-1.5"><ArrowUpRight size={15} strokeWidth={2.5} />Long</span> },
            { value: 'short', label: <span className="inline-flex items-center gap-1.5"><ArrowDownRight size={15} strokeWidth={2.5} />Short</span> },
          ]} />
      </Field>

      <div className="rounded-xl border border-line bg-surface-2/40 p-3 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Clock size={15} strokeWidth={2} className="text-muted shrink-0" />
          <label className="text-sm text-faint">Entry time</label>
          <div className="w-40">
            <input type="time" step={exact ? 1 : 60} value={form.entryTime} onChange={e => set('entryTime', e.target.value)}
              aria-label="Entry time" className={`${inputCls(errors.entryTimeUtc)} [color-scheme:dark]`} />
          </div>
          <span className="text-xs text-muted">your time</span>
        </div>
        <Choice label="Session" value={form.session || ''} onChange={v => set('session', v)}
          options={SESSIONS.map(s => ({ value: s.value, label: !form.session && where.session === s.value ? <>{s.label} <span className="text-[10px] uppercase tracking-wider text-violet-soft">auto</span></> : s.label }))} />
        <p className="text-xs text-muted">
          {where.day
            ? <>Counts toward <b className="text-faint">{dayLabel(where.day)}</b> under <b className="text-faint">{sessionName(where.session) ?? 'No session'}</b>{where.auto ? ', from the entry time (Chicago clock)' : ''}. The trading day rolls over at 5 pm Chicago.</>
            : 'Set the date and entry time to see which trading day and session it lands in.'}
        </p>
      </div>

      {allowCloseDate && (
        <label className="flex items-center gap-2.5 text-sm text-faint cursor-pointer w-fit">
          <input type="checkbox" checked={form.closedOtherDay} onChange={e => set('closedOtherDay', e.target.checked)} className="w-4 h-4 accent-violet" />
          Closed on another day?
        </label>
      )}

      <Field label="Followed my plan" error={errors.followedChecklist}>
        <Choice label="Followed my plan" value={form.followedPlan} onChange={v => set('followedPlan', v)}
          tone={v => (v === 'true' ? 'border-gain/60 bg-gain-bg text-gain' : 'border-loss/60 bg-loss-bg text-loss')}
          options={[{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]} />
      </Field>

      <Field label="Account" required error={errors.accountId}>
        <div className="flex items-start gap-3 justify-between">
          {accounts.length
            ? <Choice label="Account" error={errors.accountId} value={form.accountId ?? ''} onChange={v => set('accountId', v === '' ? null : v)}
                options={accounts.map(a => ({ value: a.id, label: a.name }))} />
            : <p className="text-sm text-muted">No active accounts.</p>}
          <button type="button" onClick={onGoAccounts} className="text-xs text-violet-soft hover:text-bright shrink-0 mt-2">Manage</button>
        </div>
        {account && (
          <span className="text-xs text-muted">
            {account.brokerAccountNumber ? <>Broker account <span className="text-faint tnum">{account.brokerAccountNumber}</span> fills in.</> : 'No broker account number on this account — add it under Accounts.'}
          </span>
        )}
      </Field>
    </Card>
  )
}

// --- the numbers ----------------------------------------------------------------------

export function ExecutionCard({ form, set, errors, figures, showExit = true, lockEntry = false, exact = false }) {
  const wrongStop = figures.stopSide === 'wrong_side'
  const partials = form.partialExits.some(l => l.price !== '' || l.qty !== '')
  return (
    <Card title="Execution">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entry price" required error={errors.entryPrice}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.entryPrice} disabled={lockEntry}
            onChange={e => set('entryPrice', e.target.value)} placeholder="0.00" aria-label="Entry price" className={inputCls(errors.entryPrice)} />
        </Field>
        {showExit ? (
          <Field label="Exit price" hint={partials ? 'average of the partials' : 'blank = still open'} error={errors.exitPrice}>
            <input type="number" inputMode="decimal" step="any" min="0" value={partials ? '' : form.exitPrice} disabled={partials}
              onChange={e => set('exitPrice', e.target.value)} placeholder={partials ? String(figures.avgExit ?? '') : '0.00'} aria-label="Exit price" className={inputCls(errors.exitPrice)} />
          </Field>
        ) : <div />}
        <Field label="Stop loss" error={errors.stopLoss}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.stopLoss} disabled={lockEntry}
            onChange={e => set('stopLoss', e.target.value)} placeholder="0.00" aria-label="Stop loss" className={inputCls(errors.stopLoss || wrongStop)} />
        </Field>
        <Field label="Target" error={errors.takeProfit}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.takeProfit} disabled={lockEntry}
            onChange={e => set('takeProfit', e.target.value)} placeholder="0.00" aria-label="Target" className={inputCls(errors.takeProfit)} />
        </Field>
        <Field label="Size" hint="contracts / lots" required error={errors.lotSize}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.lotSize} disabled={lockEntry}
            onChange={e => set('lotSize', e.target.value)} placeholder="1" aria-label="Size" className={inputCls(errors.lotSize)} />
        </Field>
        {showExit ? (
          <Field label="Fees" hint="$, all in" error={errors.fees}>
            <input type="number" inputMode="decimal" step="any" min="0" value={form.fees}
              onChange={e => set('fees', e.target.value)} placeholder="0.00" aria-label="Fees" className={inputCls(errors.fees)} />
          </Field>
        ) : <div />}
        {showExit && (
          <Field label="P&L" hint={form.pnl === '' ? 'worked out' : 'typed — overrides'} error={errors.pnl}>
            <div className="relative">
              <input type="number" inputMode="decimal" step="any" value={form.pnl} onChange={e => set('pnl', e.target.value)}
                placeholder={figures.netPnl != null ? String(figures.netPnl) : '$ +500 or −200'} aria-label="P&L" className={inputCls(errors.pnl)} />
              {form.pnl !== '' && figures.netPnl != null && (
                <button type="button" onClick={() => set('pnl', '')} className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-violet-soft hover:text-bright">use {signed(figures.netPnl)}</button>
              )}
            </div>
          </Field>
        )}
        <Field label="Planned R" hint={figures.plannedR != null && form.plannedR === '' ? 'from target' : undefined} error={errors.plannedR}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.plannedR} disabled={lockEntry}
            onChange={e => set('plannedR', e.target.value)} placeholder={figures.plannedR != null ? String(figures.plannedR) : 'e.g. 2.0'} aria-label="Planned R" className={inputCls(errors.plannedR)} />
        </Field>
        {showExit && (
          <Field label="Realized R">
            <div className={`${inputCls()} tnum ${figures.rMultiple == null ? 'text-muted' : figures.rMultiple < 0 ? 'text-loss' : 'text-gain'}`} aria-label="Realized R">
              {figures.rMultiple == null ? (figures.pnl == null ? 'after the exit' : 'needs a stop') : `${figures.rMultiple > 0 ? '+' : ''}${figures.rMultiple}R`}
            </div>
          </Field>
        )}
      </div>

      {showExit && exact && !form.closedOtherDay && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Exit time" hint={partials ? "blank = the last partial's time" : 'your time, to the second'} error={errors.exitTimeUtc}>
            <input type="time" step="1" value={form.exitTime} onChange={e => set('exitTime', e.target.value)} aria-label="Exit time" className={`${inputCls(errors.exitTimeUtc)} [color-scheme:dark]`} />
          </Field>
        </div>
      )}
      {showExit && form.closedOtherDay && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Exit date" error={errors.exitTimeUtc}>
            <input type="date" value={form.exitDate} min={form.date} onChange={e => set('exitDate', e.target.value)} aria-label="Exit date" className={`${inputCls(errors.exitTimeUtc)} [color-scheme:dark]`} />
          </Field>
          <Field label="Exit time" hint="your time">
            <input type="time" step={exact ? 1 : 60} value={form.exitTime} onChange={e => set('exitTime', e.target.value)} aria-label="Exit time" className={`${inputCls()} [color-scheme:dark]`} />
          </Field>
        </div>
      )}

      {wrongStop && (
        <p className="text-sm text-warn flex items-start gap-2 rounded-xl border border-warn/40 bg-warn-bg/60 px-3 py-2">
          <TriangleAlert size={15} strokeWidth={2.25} className="shrink-0 mt-0.5" />
          The stop is on the wrong side of the entry for a {form.direction}. It will save, but no risk or R can be worked out from it.
        </p>
      )}

      <Figures figures={figures} showExit={showExit} />
    </Card>
  )
}

function Figures({ figures, showExit }) {
  const items = []
  if (figures.riskDollars != null) items.push(<span key="r">Risk <b className="text-bright font-semibold">{money(figures.riskDollars)}</b>{figures.qty ? ` on ${figures.qty}` : ''}</span>)
  if (showExit && figures.grossPnl != null) {
    items.push(<span key="g">Gross <b className="text-bright font-semibold">{signed(figures.grossPnl)}</b></span>)
    if (figures.fees) items.push(<span key="f">fees {money(figures.fees)}</span>)
    items.push(<span key="n">net <b className={`font-semibold ${figures.netPnl < 0 ? 'text-loss' : 'text-gain'}`}>{signed(figures.netPnl)}</b></span>)
  }
  if (showExit && figures.points != null) items.push(<span key="p">{figures.points > 0 ? '+' : ''}{figures.points} pts avg</span>)
  if (!items.length) {
    return <p className="text-xs text-muted">{figures.pointValue == null && figures.qty ? 'This symbol has no known value per point — type the P&L yourself.' : 'Risk, P&L and R appear as you fill this in.'}</p>
  }
  return <p className="text-xs text-muted tnum flex flex-wrap gap-x-3 gap-y-1">{items}</p>
}

// --- the trader's reading of it ---------------------------------------------------------

export function GradeCard({ form, set, errors }) {
  return (
    <Card title="Trade grade">
      <Choice label="Trade grade" size="lg" tone={gradeTone} value={form.grade} onChange={v => set('grade', v)} error={errors.grade}
        options={GRADES.map(g => ({ value: g, label: g }))} />
    </Card>
  )
}

export function NotesCard({ value, onChange, label = 'Notes', placeholder = 'What did you see, why this entry, what happened? What would you do the same — or differently?' }) {
  return (
    <Card title={label}>
      <textarea rows={4} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className={inputCls()} />
    </Card>
  )
}

// --- closing an open trade, or editing a result -------------------------------------------

// What was recorded before the entry, read-only — or, for a trade first
// logged already closed, said plainly: its "pre-trade" fields were written
// knowing the result, so they are never presented as the plan.
export function LockedCard({ trade, accountName }) {
  const after = trade.loggedAfterClose === true || trade.importSource != null
  return (
    <section className="card p-4 sm:p-5 space-y-3">
      <div className="text-[11px] uppercase tracking-wider text-muted">
        {after ? 'Logged after the close — not a pre-trade record' : 'What you recorded before entry'}
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
        <Readout label="Symbol" value={trade.pair} />
        <Readout label="Direction" value={trade.direction === 'long' ? 'Long' : 'Short'} tone={trade.direction === 'long' ? 'text-gain' : 'text-loss'} />
        <Readout label="Entry" value={trade.entryPrice} />
        <Readout label="Size" value={trade.lotSize} />
        <Readout label="Stop" value={trade.stopLoss} />
        <Readout label="Target" value={trade.takeProfit} />
        <Readout label="Risk" value={trade.riskDollars != null ? money(trade.riskDollars) : null} />
        <Readout label="Account" value={accountName} />
      </div>
      {trade.notes && <p className="text-sm text-faint border-t border-line pt-3 whitespace-pre-wrap">{trade.notes}</p>}
    </section>
  )
}

export function ResultCard({ form, set, errors, figures }) {
  const partials = form.partialExits.some(l => l.price !== '' || l.qty !== '')
  return (
    <Card title="Result">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Exit price" hint={partials ? 'average of the partials' : undefined} required={!partials} error={errors.exitPrice}>
          <input type="number" inputMode="decimal" step="any" min="0" value={partials ? '' : form.exitPrice} disabled={partials} onChange={e => set('exitPrice', e.target.value)}
            placeholder={partials ? String(figures.avgExit ?? '') : '0.00'} aria-label="Exit price" className={inputCls(errors.exitPrice)} />
        </Field>
        <Field label="Fees" hint="$, all in" error={errors.fees}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.fees} onChange={e => set('fees', e.target.value)}
            placeholder="0.00" aria-label="Fees" className={inputCls(errors.fees)} />
        </Field>
        <Field label="Exit date" error={errors.exitTimeUtc}>
          <input type="date" value={form.exitDate} onChange={e => set('exitDate', e.target.value)} aria-label="Exit date" className={`${inputCls(errors.exitTimeUtc)} [color-scheme:dark]`} />
        </Field>
        <Field label="Exit time" hint="your time">
          <input type="time" step="1" value={form.exitTime} onChange={e => set('exitTime', e.target.value)} aria-label="Exit time" className={`${inputCls()} [color-scheme:dark]`} />
        </Field>
        <Field label="P&L" hint={form.pnl === '' ? 'worked out' : 'typed — overrides'} error={errors.pnl}>
          <input type="number" inputMode="decimal" step="any" value={form.pnl} onChange={e => set('pnl', e.target.value)}
            placeholder={figures.netPnl != null ? String(figures.netPnl) : '$'} aria-label="P&L" className={inputCls(errors.pnl)} />
        </Field>
        <Field label="Realized R">
          <div className={`${inputCls()} tnum ${figures.rMultiple == null ? 'text-muted' : figures.rMultiple < 0 ? 'text-loss' : 'text-gain'}`}>
            {figures.rMultiple == null ? '—' : `${figures.rMultiple > 0 ? '+' : ''}${figures.rMultiple}R`}
          </div>
        </Field>
      </div>
      <Figures figures={figures} showExit />
    </Card>
  )
}
