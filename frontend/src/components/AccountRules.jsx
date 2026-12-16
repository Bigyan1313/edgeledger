import { useEffect, useState } from 'react'
import { ChevronDown, EyeOff } from 'lucide-react'
import { accountsApi, DRAWDOWN_TYPES } from '../api/accounts.js'
import { money } from '../utils/money.js'
import { PROP_FIRMS } from '../constants/accounts.js'

const toForm = (a) => ({
  name: a.name ?? '',
  mode: a.mode ?? 'Live',
  propFirm: a.propFirm ?? '',
  startingBalance: a.startingBalance ?? '',
  dailyLossLimit: a.dailyLossLimit ?? '',
  maxDrawdown: a.maxDrawdown ?? '',
  drawdownType: a.drawdownType ?? '',
  drawdownLockBalance: a.drawdownLockBalance ?? '',
})

// One account: its name and distance to losing at a glance, the full form
// for its details and the firm's loss rules behind Edit, and Hide for an
// account that is blown or no longer used.
export function AccountCard({ account, onUpdated, startOpen = false }) {
  const [open, setOpen] = useState(startOpen)
  const [hiding, setHiding] = useState(false)
  const [form, setForm] = useState(() => toForm(account))
  const [standing, setStanding] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    accountsApi.standing(account.id).then(s => { if (!cancelled) setStanding(s) }).catch(() => {})
    return () => { cancelled = true }
  }, [account.id, version])

  const set = (field, value) => {
    setForm(f => ({ ...f, [field]: value }))
    setSaved(false)
    setFieldErrors(fe => { const n = { ...fe }; delete n[field]; return n })
  }

  const save = async () => {
    setSaving(true); setFieldErrors({})
    try {
      const updated = await accountsApi.update(account.id, {
        ...form,
        // A static floor has nothing to lock; clear it rather than send a stale value.
        drawdownLockBalance: form.drawdownType === 'static' ? '' : form.drawdownLockBalance,
      })
      onUpdated(updated)
      setSaved(true)
      setVersion(v => v + 1)
    } catch (err) {
      setFieldErrors(Object.fromEntries((err.fieldErrors ?? [{ field: '_', message: err.message }]).map(f => [f.field, f.message])))
    } finally {
      setSaving(false)
    }
  }

  const hide = async (status) => {
    setSaving(true)
    try { onUpdated(await accountsApi.update(account.id, { status })) } catch (err) {
      setFieldErrors({ _: err.message }); setSaving(false)
    }
  }

  const trailing = form.drawdownType === 'eod_trailing' || form.drawdownType === 'intraday_trailing'
  const firm = account.mode === 'Demo' ? (account.propFirm || 'Demo') : 'Live'

  return (
    <div className="card p-4 sm:p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-bright truncate">{account.name} <span className="text-xs font-normal text-muted">· {firm}</span></p>
          <StandingLine standing={standing} />
        </div>
        <button type="button" onClick={() => { setHiding(h => !h); setOpen(false) }} aria-expanded={hiding}
          className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-line bg-surface-2 text-faint hover:text-bright hover:bg-surface-3 transition-colors inline-flex items-center gap-1">
          <EyeOff size={13} strokeWidth={2} /> Hide
        </button>
        <button type="button" onClick={() => { setOpen(o => !o); setHiding(false) }} aria-expanded={open}
          className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-violet/40 bg-violet/15 text-violet-soft hover:bg-violet/25 transition-colors inline-flex items-center gap-1">
          {open ? 'Done' : 'Edit'} <ChevronDown size={13} strokeWidth={2.25} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {hiding && (
        <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-3 space-y-2.5">
          <p className="text-sm text-faint">
            Hide <b className="text-bright">{account.name}</b>? It leaves the pickers and the day's plan. Its trades stay in
            History and can still be counted in the stats; it can be shown again any time.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={saving} onClick={() => hide('blown')}
              className="text-sm px-3 py-1.5 rounded-lg border border-loss/50 bg-loss-bg/70 text-loss hover:bg-loss/20 disabled:opacity-50 transition-colors">
              Blown — hide it
            </button>
            <button type="button" disabled={saving} onClick={() => hide('inactive')}
              className="text-sm px-3 py-1.5 rounded-lg border border-line bg-surface-3 text-bright hover:brightness-110 disabled:opacity-50 transition">
              Not using it — hide it
            </button>
            <button type="button" onClick={() => setHiding(false)} className="text-sm px-3 py-1.5 text-muted hover:text-bright">Cancel</button>
          </div>
          {fieldErrors._ && <p className="text-xs text-red-400">{fieldErrors._}</p>}
        </div>
      )}

      {open && <>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <Field label="Name" error={fieldErrors.name}>
          <input value={form.name} onChange={e => set('name', e.target.value)} className={inputCls(fieldErrors.name)} />
        </Field>
        <Field label="Mode" error={fieldErrors.mode}>
          <select value={form.mode} onChange={e => set('mode', e.target.value)} className={inputCls(fieldErrors.mode)}>
            <option value="Live">Live</option>
            <option value="Demo">Demo / prop</option>
          </select>
        </Field>
        {form.mode === 'Demo' && (
          <Field label="Prop firm" error={fieldErrors.propFirm}>
            <input list={`firms-${account.id}`} value={form.propFirm} onChange={e => set('propFirm', e.target.value)}
              placeholder="e.g. Lucid Trading" className={inputCls(fieldErrors.propFirm)} />
            <datalist id={`firms-${account.id}`}>{PROP_FIRMS.map(f => <option key={f} value={f} />)}</datalist>
          </Field>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <Field label="Starting balance" error={fieldErrors.startingBalance}>
          <Dollar value={form.startingBalance} onChange={v => set('startingBalance', v)} placeholder="50000" error={fieldErrors.startingBalance} />
        </Field>
        <Field label="Daily loss limit" error={fieldErrors.dailyLossLimit}>
          <Dollar value={form.dailyLossLimit} onChange={v => set('dailyLossLimit', v)} placeholder="1000" error={fieldErrors.dailyLossLimit} />
        </Field>
        <Field label="Max drawdown" error={fieldErrors.maxDrawdown}>
          <Dollar value={form.maxDrawdown} onChange={v => set('maxDrawdown', v)} placeholder="2000" error={fieldErrors.maxDrawdown} />
        </Field>
        <Field label="Drawdown type" error={fieldErrors.drawdownType}>
          <select value={form.drawdownType} onChange={e => set('drawdownType', e.target.value)} className={inputCls(fieldErrors.drawdownType)}>
            <option value="">None</option>
            {DRAWDOWN_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Field>
        {trailing && (
          <Field label="Trail stops at" hint="balance" error={fieldErrors.drawdownLockBalance}>
            <Dollar value={form.drawdownLockBalance} onChange={v => set('drawdownLockBalance', v)} placeholder="e.g. 50100" error={fieldErrors.drawdownLockBalance} />
          </Field>
        )}
      </div>
      {fieldErrors._ && <p className="text-xs text-red-400">{fieldErrors._}</p>}
      {standing?.notes?.length > 0 && standing.status !== 'no_rules' && (
        <ul className="text-[11px] text-muted space-y-0.5">{standing.notes.map(n => <li key={n}>· {n}</li>)}</ul>
      )}
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={saving}
          className="px-4 py-2 rounded-xl bg-violet text-white text-sm font-semibold hover:brightness-110 disabled:opacity-50 transition">
          {saving ? 'Saving…' : 'Save'}
        </button>
        {saved && <span className="text-sm text-gain">Saved</span>}
      </div>
      </>}
    </div>
  )
}

function StandingLine({ standing }) {
  if (!standing) return null
  if (!standing.configured) return <span className="block text-xs text-muted mt-0.5">Set a starting balance to track it</span>
  const tone = standing.status === 'breached' || standing.status === 'danger' ? 'text-loss' : 'text-faint'
  return (
    <span className={`block text-xs tnum mt-0.5 ${tone}`}>
      Balance {money(standing.balance)}
      {standing.room != null && <> · <b className="font-semibold">{money(standing.room)}</b> to the {standing.binding === 'daily' ? 'daily limit' : 'drawdown floor'}</>}
    </span>
  )
}

function Dollar({ value, onChange, placeholder, error }) {
  return (
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
      <input type="number" inputMode="decimal" step="any" min="0" value={value} onChange={e => onChange(e.target.value)}
        placeholder={placeholder} className={`${inputCls(error)} pl-7`} />
    </div>
  )
}

function Field({ label, hint, error, children }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">
        {label}{hint && <span className="ml-1.5 normal-case tracking-normal text-gray-600">{hint}</span>}
      </label>
      {children}
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  )
}

const baseInput = 'bg-surface-2 border rounded-xl px-3 py-2.5 text-sm text-bright placeholder:text-muted/70 focus:outline-none w-full transition-colors'
const inputCls = (error) => `${baseInput} ${error ? 'border-loss/70 focus:border-loss' : 'border-line focus:border-violet-soft/70'}`
