import { useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Card, Field, Choice } from './ui.jsx'
import { inputCls } from './styles.js'
import { chipsFor } from '../../constants/logTrade.js'
import { profileApi } from '../../api/profile.js'

// --- partial exits and add-ons ---------------------------------------------------------

function LegList({ label, hint, rows, onChange, error, addLabel }) {
  const setRow = (i, k, v) => onChange(rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)))
  return (
    <Field label={label} hint={hint} error={error}>
      <div className="space-y-2">
        {rows.map((r, i) => (
          // On a phone the time takes its own line under price and size.
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)_minmax(0,0.9fr)_auto] gap-2 items-center">
            <input type="number" inputMode="decimal" step="any" min="0" value={r.price} onChange={e => setRow(i, 'price', e.target.value)}
              placeholder="Price" aria-label={`${label} ${i + 1} price`} className={inputCls()} />
            <input type="number" inputMode="decimal" step="any" min="0" value={r.qty} onChange={e => setRow(i, 'qty', e.target.value)}
              placeholder="Size" aria-label={`${label} ${i + 1} size`} className={inputCls()} />
            <input type="time" step="1" value={r.time} onChange={e => setRow(i, 'time', e.target.value)}
              aria-label={`${label} ${i + 1} time`} className={`${inputCls()} [color-scheme:dark] col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto`} />
            <button type="button" onClick={() => onChange(rows.filter((_, idx) => idx !== i))} aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
              className="p-2 text-muted hover:text-loss col-start-3 row-start-1 sm:col-start-auto sm:row-start-auto"><X size={15} /></button>
          </div>
        ))}
        <button type="button" onClick={() => onChange([...rows, { price: '', qty: '', time: '' }])}
          className="text-sm text-violet-soft hover:text-bright inline-flex items-center gap-1.5"><Plus size={14} /> {addLabel}</button>
      </div>
    </Field>
  )
}

export function FillsCard({ form, set, errors, figures }) {
  const exited = form.partialExits.reduce((s, l) => s + (Number(l.qty) || 0), 0)
  const added = form.addOns.reduce((s, l) => s + (Number(l.qty) || 0), 0)
  const position = (Number(form.lotSize) || 0) + added
  return (
    <Card title="Partials and add-ons">
      <LegList label="Partial exit" hint="each piece taken off" rows={form.partialExits} onChange={v => set('partialExits', v)}
        error={errors.partialExits} addLabel="Add partial" />
      {exited > 0 && (
        <p className={`text-xs tnum ${exited === position ? 'text-muted' : 'text-warn'}`}>
          {exited} of {position} out{exited === position ? ` · average exit ${figures.avgExit ?? '—'}` : ' — the partials must add up to the position to close it'}.
          {' '}With partials, the exit price is their average.
        </p>
      )}
      <LegList label="Add-on" hint="size added after entry" rows={form.addOns} onChange={v => set('addOns', v)}
        error={errors.addOns} addLabel="Add add-on" />
      {form.addOns.length > 0 && figures.avgEntry != null && (
        <p className="text-xs text-muted tnum">Average entry {figures.avgEntry} on {figures.qty}. Risk and R are measured from it.</p>
      )}
    </Card>
  )
}

// --- how far it went, and why it was closed ----------------------------------------------

export function ExcursionCard({ form, set, errors, profile, onProfileSaved }) {
  return (
    <Card title="Excursion and exit">
      <div className="grid grid-cols-2 gap-3">
        <Field label="MAE" hint="worst against you, $" error={errors.mae}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.mae} onChange={e => set('mae', e.target.value)}
            placeholder="Against you, in $" aria-label="MAE" className={inputCls(errors.mae)} />
        </Field>
        <Field label="MFE" hint="best in your favour, $" error={errors.mfe}>
          <input type="number" inputMode="decimal" step="any" min="0" value={form.mfe} onChange={e => set('mfe', e.target.value)}
            placeholder="In your favour, in $" aria-label="MFE" className={inputCls(errors.mfe)} />
        </Field>
      </div>
      <ChipGroup label="Exit reason" group="exitReasons" single value={form.exitReason} onChange={v => set('exitReason', v)}
        profile={profile} onProfileSaved={onProfileSaved} empty="Nothing here yet — add the reasons you actually exit for." />
    </Card>
  )
}

// --- what the trade was built on ------------------------------------------------------------

export function SetupCard({ form, set, profile, onProfileSaved, locked = false }) {
  const chip = (label, group, field, single = false) => (
    <ChipGroup label={label} group={group} single={single} value={form[field]} onChange={v => set(field, v)}
      profile={profile} onProfileSaved={onProfileSaved} disabled={locked} />
  )
  return (
    <Card title="Setup and confluence">
      {chip('Setup', 'setups', 'technicalSetup', true)}
      {chip('Liquidity target', 'liquidityTargets', 'liquidityTargets')}
      {chip('Confluences', 'confluences', 'confluences')}
      {chip('Confirmations', 'confirmations', 'confirmations')}
      {chip('Bonus', 'bonusConfluences', 'bonusConfluences')}
      <Field label="Revenge trade after a loss?">
        <Choice label="Revenge trade after a loss?" value={form.revengeTrade} onChange={v => set('revengeTrade', v)} disabled={locked}
          tone={v => (v === 'true' ? 'border-loss/60 bg-loss-bg text-loss' : 'border-gain/60 bg-gain-bg text-gain')}
          options={[{ value: 'false', label: 'No' }, { value: 'true', label: 'Yes' }]} />
      </Field>
    </Card>
  )
}

export function EmotionsCard({ form, set, profile, onProfileSaved }) {
  return (
    <Card title="Emotions and psychology">
      <ChipGroup label="What kept you disciplined" group="emotionsPositive" value={form.emotionsPositive} onChange={v => set('emotionsPositive', v)}
        profile={profile} onProfileSaved={onProfileSaved} tone="gain" />
      <ChipGroup label="What hurt this trade" group="emotionsNegative" value={form.emotionsNegative} onChange={v => set('emotionsNegative', v)}
        profile={profile} onProfileSaved={onProfileSaved} tone="loss" />
    </Card>
  )
}

// --- a chip group the trader can extend, rename and prune -----------------------------------

// Picks are stored on the trade as their text, so renaming or removing a chip
// changes the list offered from now on and leaves saved trades as written. A
// pick that is no longer in the list still shows, so it can be seen and unpicked.
export function ChipGroup({ label, group, value, onChange, single = false, profile, onProfileSaved, disabled = false, tone, empty }) {
  const [editing, setEditing] = useState(false)
  const options = chipsFor(profile, group)
  const picked = single ? (value ? [value] : []) : value
  const shown = [...options, ...picked.filter(p => !options.includes(p))]
  const on = tone === 'gain' ? 'border-gain/60 bg-gain-bg text-gain' : tone === 'loss' ? 'border-loss/60 bg-loss-bg text-loss' : 'border-violet-soft/70 bg-violet/25 text-bright'
  const toggle = (label) => {
    if (single) onChange(value === label ? '' : label)
    else onChange(picked.includes(label) ? picked.filter(p => p !== label) : [...picked, label])
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">{label}</span>
        {!disabled && (
          <button type="button" onClick={() => setEditing(e => !e)} className="text-xs text-muted hover:text-bright inline-flex items-center gap-1">
            <Pencil size={11} /> {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
      {editing
        ? <ChipEditor group={group} options={options} profile={profile} onProfileSaved={onProfileSaved}
            onRenamed={(from, to) => { if (picked.includes(from)) onChange(single ? to : picked.map(p => (p === from ? to : p))) }} />
        : (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
            {shown.map(c => (
              <button key={c} type="button" disabled={disabled} aria-pressed={picked.includes(c)} onClick={() => toggle(c)}
                className={`text-sm px-2.5 py-1 rounded-lg border transition-colors disabled:opacity-60 ${picked.includes(c) ? on : 'border-line bg-surface-2 text-muted hover:text-faint'}`}>
                {c}
              </button>
            ))}
            {!shown.length && <p className="text-xs text-muted">{empty ?? 'No chips yet — Edit to add some.'}</p>}
          </div>
        )}
    </div>
  )
}

function ChipEditor({ group, options, profile, onProfileSaved, onRenamed }) {
  const [list, setList] = useState(options)
  const [adding, setAdding] = useState('')
  const [renaming, setRenaming] = useState(null) // { index, text }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const persist = async (next, rename = null) => {
    setSaving(true); setError(null)
    try {
      const saved = await profileApi.save({ chipOptions: { ...(profile?.chipOptions ?? {}), [group]: next } })
      setList(saved.chipOptions?.[group] ?? next)
      onProfileSaved?.(saved)
      if (rename) onRenamed(rename.from, rename.to)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }
  const add = () => {
    const t = adding.trim()
    if (!t) return
    if (list.some(c => c.toLowerCase() === t.toLowerCase())) { setError('That chip is already there.'); return }
    setAdding('')
    persist([...list, t])
  }
  const commitRename = () => {
    const { index, text } = renaming
    const t = text.trim()
    setRenaming(null)
    if (!t || t === list[index]) return
    persist(list.map((c, i) => (i === index ? t : c)), { from: list[index], to: t })
  }

  return (
    <div className="rounded-xl border border-line bg-surface-2/40 p-3 space-y-2">
      <ul className="space-y-1.5">
        {list.map((c, i) => (
          <li key={`${c}-${i}`} className="flex items-center gap-2">
            {renaming?.index === i ? (
              <>
                <input value={renaming.text} onChange={e => setRenaming({ index: i, text: e.target.value })} autoFocus aria-label={`Rename ${c}`}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commitRename() } if (e.key === 'Escape') setRenaming(null) }}
                  className={`${inputCls()} py-1.5`} />
                <button type="button" onClick={commitRename} aria-label="Save name" className="p-1.5 text-gain"><Check size={15} /></button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm text-faint truncate">{c}</span>
                <button type="button" onClick={() => setRenaming({ index: i, text: c })} aria-label={`Rename ${c}`} className="p-1.5 text-muted hover:text-bright"><Pencil size={13} /></button>
                <button type="button" onClick={() => persist(list.filter((_, idx) => idx !== i))} aria-label={`Remove ${c}`} className="p-1.5 text-muted hover:text-loss"><Trash2 size={13} /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input value={adding} onChange={e => setAdding(e.target.value)} placeholder="Add your own…" aria-label="New chip" maxLength={60}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} className={`${inputCls()} py-1.5`} />
        <button type="button" onClick={add} disabled={saving || !adding.trim()} className="shrink-0 px-3 rounded-xl border border-line bg-surface-2 text-sm text-faint hover:text-bright disabled:opacity-40">Add</button>
      </div>
      <p className="text-[11px] text-muted">{saving ? 'Saving…' : 'Saved to your account. Renaming or removing a chip leaves trades already saved as they were written.'}</p>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

