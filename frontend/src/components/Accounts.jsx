import { useState } from 'react'
import { Wallet, Plus, Eye, EyeOff, ChevronDown } from 'lucide-react'
import { accountsApi } from '../api/accounts.js'
import { PROP_FIRMS, isHiddenAccount } from '../constants/accounts.js'
import { AccountCard } from './AccountRules.jsx'

// The accounts being traded now, each with its details and its firm's loss
// rules one tap away. A blown or unused account is hidden rather than
// deleted: it leaves the pickers and the day's plan, and its trades stay in
// History and the stats.
export default function Accounts({ accounts, onAdd, onUpdated }) {
  const active = accounts.filter(a => !isHiddenAccount(a))
  const hidden = accounts.filter(isHiddenAccount)
  const [adding, setAdding] = useState(accounts.length === 0)
  const [showHidden, setShowHidden] = useState(false)
  const [justAdded, setJustAdded] = useState(null)

  const add = async (data) => {
    const acct = await onAdd(data)
    setAdding(false)
    setJustAdded(acct.id)
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl font-semibold text-bright tracking-tight flex items-center gap-2">
            <Wallet size={20} strokeWidth={2} className="text-violet-soft" /> Accounts
          </h2>
          <p className="text-xs text-muted mt-1 max-w-md">
            The accounts you trade now. Blown or unused ones are hidden — their trades stay in History and the stats.
          </p>
        </div>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)}
            className="text-sm px-3 py-2 rounded-xl bg-violet text-white font-semibold hover:brightness-110 transition inline-flex items-center gap-1.5">
            <Plus size={15} strokeWidth={2.25} /> Add account
          </button>
        )}
      </div>

      {adding && <AddAccount onSave={add} onCancel={accounts.length ? () => setAdding(false) : null} />}

      {active.length === 0 && !adding && (
        <p className="card p-5 text-sm text-muted">No active accounts. Add the one you are trading now, or show a hidden one again.</p>
      )}
      <div className="space-y-3">
        {active.map(a => <AccountCard key={a.id} account={a} onUpdated={onUpdated} startOpen={a.id === justAdded} />)}
      </div>

      {hidden.length > 0 && (
        <section>
          <button type="button" onClick={() => setShowHidden(s => !s)} aria-expanded={showHidden}
            className="text-sm text-faint hover:text-bright inline-flex items-center gap-1.5 transition-colors">
            <EyeOff size={14} strokeWidth={2} /> Hidden ({hidden.length})
            <ChevronDown size={14} strokeWidth={2.25} className={`transition-transform ${showHidden ? 'rotate-180' : ''}`} />
          </button>
          {showHidden && (
            <div className="card divide-y divide-line-soft overflow-hidden mt-2">
              {hidden.map(a => <HiddenRow key={a.id} account={a} onUpdated={onUpdated} />)}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function HiddenRow({ account, onUpdated }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const show = async () => {
    setBusy(true); setError(null)
    try { onUpdated(await accountsApi.update(account.id, { status: 'active' })) } catch (err) { setError(err.message); setBusy(false) }
  }
  const since = account.statusChangedAt
    ? new Date(account.statusChangedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : null
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-sm">
      <span className="text-faint truncate flex-1 min-w-0">{account.name}</span>
      <span className={`text-xs px-2 py-0.5 rounded-full border shrink-0 ${account.status === 'blown' ? 'border-loss/40 bg-loss-bg text-loss/90' : 'border-line bg-surface-2 text-muted'}`}>
        {account.status === 'blown' ? 'Blown' : 'Not using'}{since ? ` · ${since}` : ''}
      </span>
      <button type="button" onClick={show} disabled={busy}
        className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-line bg-surface-2 text-faint hover:text-bright hover:bg-surface-3 disabled:opacity-50 transition-colors inline-flex items-center gap-1">
        <Eye size={13} strokeWidth={2} /> Show again
      </button>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  )
}

function AddAccount({ onSave, onCancel }) {
  const [form, setForm] = useState({ name: '', mode: 'Demo', propFirm: '', startingBalance: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const submit = async () => {
    if (!form.name.trim()) { setError('Give the account a name.'); return }
    setBusy(true); setError(null)
    try {
      await onSave({ ...form, name: form.name.trim(), propFirm: form.mode === 'Demo' ? form.propFirm.trim() || null : null })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <section className="card p-5 space-y-4" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit() } }}>
      <h3 className="text-base font-semibold text-bright">New account</h3>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name">
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Lucid Flex 50K" autoFocus className={inputCls} />
        </Field>
        <Field label="Type">
          <div className="flex gap-2">
            {[['Demo', 'Prop / demo'], ['Live', 'Live']].map(([v, label]) => (
              <button key={v} type="button" onClick={() => set('mode', v)} aria-pressed={form.mode === v}
                className={`flex-1 py-2.5 rounded-xl text-sm border transition-colors ${form.mode === v ? 'border-violet-soft/70 bg-violet/20 text-bright' : 'border-line bg-surface-2 text-muted hover:text-faint'}`}>
                {label}
              </button>
            ))}
          </div>
        </Field>
        {form.mode === 'Demo' && (
          <Field label="Prop firm">
            <input list="new-account-firms" value={form.propFirm} onChange={e => set('propFirm', e.target.value)} placeholder="e.g. Lucid Trading" className={inputCls} />
            <datalist id="new-account-firms">{PROP_FIRMS.map(f => <option key={f} value={f} />)}</datalist>
          </Field>
        )}
        <Field label="Starting balance">
          <input type="number" inputMode="decimal" step="any" min="0" value={form.startingBalance} onChange={e => set('startingBalance', e.target.value)} placeholder="50000" className={inputCls} />
        </Field>
      </div>
      <p className="text-xs text-muted">Its daily loss limit and drawdown can be set right after, under Edit.</p>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={submit} disabled={busy}
          className="px-4 py-2 rounded-xl bg-violet text-white text-sm font-semibold hover:brightness-110 disabled:opacity-50 transition">
          {busy ? 'Saving…' : 'Save account'}
        </button>
        {onCancel && <button type="button" onClick={onCancel} className="px-3 py-2 text-sm text-muted hover:text-bright">Cancel</button>}
      </div>
    </section>
  )
}

function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-gray-400 uppercase tracking-wider">{label}</label>
      {children}
    </div>
  )
}

const inputCls = 'bg-surface-2 border border-line rounded-xl px-3 py-2.5 text-sm text-bright placeholder:text-muted/70 focus:outline-none focus:border-violet-soft/70 w-full transition-colors'
