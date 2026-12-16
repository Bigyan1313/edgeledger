import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileUp, ImageUp, Settings2, Trash2, X, FileClock } from 'lucide-react'
import { tradesApi } from '../../api/trades.js'
import { sessionsApi } from '../../api/sessions.js'
import { accountsApi } from '../../api/accounts.js'
import { profileApi } from '../../api/profile.js'
import ScreenshotImport from '../ScreenshotImport.jsx'
import Pictures from './Pictures.jsx'
import { GateStrip, StandingStrip, RefusalPanel } from './strips.jsx'
import { TradeInfoCard, ExecutionCard, GradeCard, NotesCard, LockedCard, ResultCard } from './BasicFields.jsx'
import { emptyForm, tradeToForm, toPayload, resultPayload, liveFigures, landing, toInstant, hasExit, hasPartials, filledCount, nowParts } from './form.js'
import { FillsCard, ExcursionCard, SetupCard, EmotionsCard } from './AdvancedFields.jsx'
import NoTradeDayFields from './NoTradeDay.jsx'
import { noTradeDaysApi } from '../../api/noTradeDays.js'
import { listDrafts, saveDraft, deleteDraft, newDraftId } from '../../utils/drafts.js'
import { DEFAULT_SESSION_WINDOWS, effectiveWindows, SESSIONS, tradingDay } from '../../utils/tradingDay.js'
import { isoToZonedInput } from '../../utils/datetime.js'
import { inputCls } from './styles.js'

const TABS = [
  { id: 'basic', label: 'Basic' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'noTrade', label: 'No Trade Day' },
]

// The fields that lock when an open trade is saved, as the amend path takes them.
const AMENDABLE = ['pair', 'direction', 'entryTimeUtc', 'assetClass', 'tradeType', 'marketSession', 'followedChecklist',
  'entryPrice', 'stopLoss', 'takeProfit', 'lotSize', 'plannedR', 'notes', 'brokerPositionId',
  'technicalSetup', 'liquidityTargets', 'confluences', 'confirmations', 'bonusConfluences', 'revengeTrade']

// Log Trade: a large panel over the page.
//
//   new     a trade, open (no exit yet: its pre-trade fields lock on save) or
//           already closed (saved complete, marked as logged after the close)
//   close   an open trade's result; what was recorded before entry stays locked
//   review  a closed trade's result, edited
//   amend   an open or closed trade's locked fields, changed on the record
export default function LogTradePanel({
  mode = 'new', trade = null, accounts, allAccounts = accounts, profile, timeZone,
  initialAccountId = null, onClose, onSaved, onSavedNoTradeDay, onImportCsv, onGoSession, onGoAccounts, onProfileSaved,
}) {
  const sessionWindows = profile?.sessionWindows ?? null
  const [form, setForm] = useState(() => {
    if (!trade) return emptyForm({ timeZone, accountId: initialAccountId ?? (accounts.length === 1 ? accounts[0].id : null) })
    const f = tradeToForm(trade, timeZone)
    // Closing: the exit is now, unless a time is already there.
    if (mode === 'close' && !f.exitDate) Object.assign(f, (({ date, time }) => ({ exitDate: date, exitTime: time }))(nowParts(timeZone)))
    return f
  })
  const [tab, setTab] = useState('basic')
  const [errors, setErrors] = useState({})
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState(null)
  const [reason, setReason] = useState('')
  const [reading, setReading] = useState(false)
  const [menu, setMenu] = useState(null) // 'import' | 'settings'

  // No Trade Day: its own small form, kept apart from the trade's so moving
  // between tabs loses neither. The day's existing record, if any, is loaded.
  const [ntd, setNtd] = useState(() => ({ date: tradingDay(new Date()), outcome: '', notes: '', screenshots: [] }))
  const [ntdStatus, setNtdStatus] = useState(null)
  const setN = (k, v) => {
    setNtd(n => ({ ...n, [k]: v }))
    setErrors(prev => { if (!prev[k]) return prev; const next = { ...prev }; delete next[k]; return next })
  }
  useEffect(() => {
    if (tab !== 'noTrade' || !/^\d{4}-\d{2}-\d{2}$/.test(ntd.date)) return
    let cancelled = false
    noTradeDaysApi.day(ntd.date).then(d => {
      if (cancelled) return
      setNtdStatus(d)
      if (d.record) setNtd(n => ({ ...n, outcome: d.record.outcome, notes: d.record.notes ?? '', screenshots: d.record.screenshots ?? [] }))
    }).catch(() => { if (!cancelled) setNtdStatus(null) })
    return () => { cancelled = true }
  }, [tab, ntd.date])

  // Drafts: new trades only. The prompt offers what is already on this device.
  const [drafts, setDrafts] = useState(() => (mode === 'new' ? listDrafts() : []))
  const [draftId, setDraftId] = useState(null)
  const [draftNote, setDraftNote] = useState(null)
  const choosingDraft = mode === 'new' && draftId === null && drafts.length > 0

  const set = (field, value) => {
    setForm(f => ({ ...f, [field]: value }))
    setErrors(prev => {
      if (!prev[field] && !(field === 'date' || field === 'entryTime') && !(field === 'exitDate' || field === 'exitTime')) return prev
      const next = { ...prev }
      delete next[field]
      if (field === 'date' || field === 'entryTime') delete next.entryTimeUtc
      if (field === 'exitDate' || field === 'exitTime') delete next.exitTimeUtc
      return next
    })
  }

  // Autosave the draft a moment after typing stops.
  useEffect(() => {
    if (mode !== 'new' || choosingDraft || filledCount(form) === 0) return
    const id = draftId ?? newDraftId()
    const timer = setTimeout(() => {
      if (!draftId) setDraftId(id)
      const r = saveDraft({ id, updatedAt: Date.now(), form })
      setDraftNote(r.kept ? (r.pictures ? null : 'Draft kept without its pictures — they are too large for this device.') : null)
    }, 600)
    return () => clearTimeout(timer)
  }, [form, mode, draftId, choosingDraft])

  // The page under the panel does not scroll; Escape closes (a draft is kept).
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape' && !menu) onClose() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [onClose, menu])

  // The day's plan as it applies to the chosen account, and how far that
  // account is from losing — new trades only.
  const [gate, setGate] = useState(null)
  useEffect(() => {
    if (mode !== 'new' || form.accountId == null) return
    let cancelled = false
    sessionsApi.forAccount(form.accountId).then(g => { if (!cancelled) setGate(g) }).catch(() => { if (!cancelled) setGate(null) })
    return () => { cancelled = true }
  }, [mode, form.accountId])

  const [standing, setStanding] = useState(null)
  useEffect(() => {
    if (mode !== 'new' || form.accountId == null) return
    let cancelled = false
    const timer = setTimeout(() => {
      accountsApi.standing(form.accountId, { pair: form.pair, entryPrice: form.entryPrice, stopLoss: form.stopLoss, lotSize: form.lotSize, direction: form.direction })
        .then(st => { if (!cancelled) setStanding(st) })
        .catch(() => { if (!cancelled) setStanding(null) })
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [mode, form.accountId, form.pair, form.entryPrice, form.stopLoss, form.lotSize, form.direction])

  const figures = useMemo(() => liveFigures(form), [form])
  const where = useMemo(() => landing(form, timeZone, sessionWindows), [form, timeZone, sessionWindows])
  const closedNow = mode === 'new' && hasExit(form)
  const accountName = allAccounts.find(a => a.id === (trade?.accountId ?? form.accountId))?.name

  // Required before sending: symbol, direction, entry, size, account, and a
  // readable entry date and time. The server checks the rest.
  const localErrors = () => {
    const e = {}
    if (mode === 'new' || mode === 'amend') {
      if (!form.pair.trim()) e.pair = 'Symbol is required.'
      if (!form.direction) e.direction = 'Choose Long or Short.'
      if (form.entryPrice === '') e.entryPrice = 'Entry price is required.'
      if (form.lotSize === '') e.lotSize = 'Size is required.'
      if (!where.at) e.entryTimeUtc = 'Enter a valid date and time.'
    }
    if (mode === 'new' && form.accountId == null) e.accountId = 'Choose the account this trade was on.'
    if ((mode === 'close' || mode === 'review') && form.exitPrice === '' && !hasPartials(form)) e.exitPrice = 'Exit price is required.'
    if (mode === 'close' && !toInstant(form.exitDate, form.exitTime, timeZone)) e.exitTimeUtc = 'Enter the exit date and time.'
    if (mode === 'amend' && !reason.trim()) e.reason = 'Say why — that is the part of the record worth keeping.'
    return e
  }

  const saveNoTradeDay = async () => {
    const e = {}
    if (!ntd.date) e.date = 'Choose the day.'
    if (!ntd.outcome) e.outcome = 'How was it — followed the rules, missed a trade, or a day off?'
    setErrors(e); setError(null)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const body = { outcome: ntd.outcome, notes: ntd.notes, screenshots: ntd.screenshots }
      const saved = ntdStatus?.record ? await noTradeDaysApi.update(ntdStatus.record.id, body) : await noTradeDaysApi.create({ date: ntd.date, ...body })
      onSavedNoTradeDay?.(saved)
    } catch (err) {
      const fe = Object.fromEntries((err.fieldErrors ?? []).map(f => [f.field, f.message]))
      setErrors(fe)
      setError(Object.keys(fe).length ? null : err.message)
    } finally {
      setSaving(false)
    }
  }

  const save = async ({ acknowledgeRuleBreak = false } = {}) => {
    if (mode === 'new' && tab === 'noTrade') return saveNoTradeDay()
    const e = localErrors()
    setErrors(e); setError(null); setRefusal(null)
    if (Object.keys(e).length) return
    setSaving(true)
    const account = allAccounts.find(a => a.id === form.accountId)
    const payload = toPayload(form, { timeZone, sessionWindows, account })
    const result = {
      ...resultPayload({ ...form, closedOtherDay: true }, timeZone),
      exitTimeUtc: toInstant(form.exitDate, form.exitTime, timeZone),
      emotionsPositive: form.emotionsPositive,
      emotionsNegative: form.emotionsNegative,
      grade: form.grade || null,
      name: form.name.trim() || null,
      exitNotes: form.exitNotes.trim() || null,
      screenshots: form.screenshots,
    }
    try {
      let saved
      if (mode === 'new') {
        saved = await tradesApi.create({ ...payload, ...(acknowledgeRuleBreak ? { acknowledgeRuleBreak: true } : {}) })
        if (draftId) deleteDraft(draftId)
      } else if (mode === 'close') {
        saved = await tradesApi.close(trade.id, result)
      } else if (mode === 'review') {
        saved = await tradesApi.update(trade.id, result)
      } else {
        saved = await tradesApi.amend(trade.id, Object.fromEntries(AMENDABLE.map(k => [k, payload[k]])), reason.trim())
        const extra = { name: payload.name, grade: payload.grade, screenshots: payload.screenshots, emotionsPositive: payload.emotionsPositive, emotionsNegative: payload.emotionsNegative }
        const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
        if (!same(extra.name, trade.name) || !same(extra.grade, trade.grade) || !same(extra.screenshots, trade.screenshots ?? [])
          || !same(extra.emotionsPositive, trade.emotionsPositive ?? []) || !same(extra.emotionsNegative, trade.emotionsNegative ?? [])) {
          saved = await tradesApi.update(trade.id, extra)
        }
      }
      onSaved(saved)
    } catch (err) {
      if (err.code === 'SESSION_RULES') {
        setRefusal({ violations: err.violations, session: err.session })
      } else {
        const fe = Object.fromEntries((err.fieldErrors ?? []).map(f => [f.field.split('.')[0], f.message]))
        setErrors(fe)
        setError(Object.keys(fe).length ? null : err.message)
      }
    } finally {
      setSaving(false)
    }
  }

  // A screenshot read by the model fills what it found; nothing typed is wiped.
  const applyExtraction = (fields) => {
    setForm(f => {
      const next = { ...f }
      for (const k of ['pair', 'direction', 'entryPrice', 'stopLoss', 'takeProfit', 'lotSize', 'exitPrice', 'brokerPositionId']) {
        if (fields[k] != null) next[k] = String(fields[k])
      }
      if (fields.entryTimeUtc) {
        const [date, time] = isoToZonedInput(fields.entryTimeUtc, timeZone).split('T')
        next.date = date; next.entryTime = time.slice(0, 8)
      }
      return next
    })
    setReading(false)
  }

  const title = { new: 'Log Trade', close: `Close trade #${trade?.id}`, review: `Edit result · #${trade?.id}`, amend: `Amend · #${trade?.id}` }[mode]
  const noTrade = mode === 'new' && tab === 'noTrade'
  const saveLabel = saving ? 'Saving…' : noTrade ? 'Save no trade day' : {
    new: closedNow ? 'Save closed trade' : 'Save open trade',
    close: 'Close trade', review: 'Save result', amend: 'Save amendment',
  }[mode]
  const errorCount = Object.keys(errors).length
  // Amending shows every locked field; a new trade shows the Advanced ones on
  // that tab. Whatever is typed stays when the tab changes.
  const advanced = mode === 'amend' || tab === 'advanced'

  return createPortal(
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="absolute inset-0 sm:inset-3 lg:inset-y-5 lg:inset-x-6 xl:mx-auto xl:max-w-6xl bg-ink sm:rounded-[28px] border-line sm:border shadow-2xl flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] sm:pt-0">
        {/* Header */}
        <header className="flex items-center gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b border-line-soft">
          <div className="min-w-0 shrink-0">
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted">Journal</div>
            <h2 className="text-lg sm:text-xl font-semibold text-bright tracking-tight truncate">{title}</h2>
          </div>
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Trade name (optional)" aria-label="Trade name"
            maxLength={80} className="hidden md:block mx-auto w-64 bg-surface-2/70 border border-line rounded-xl px-3 py-2 text-sm text-center text-bright placeholder:text-muted focus:outline-none focus:border-violet-soft/70" />
          <div className="ml-auto flex items-center gap-2 relative">
            {mode === 'new' && (
              <button type="button" onClick={() => setMenu(m => (m === 'import' ? null : 'import'))} aria-expanded={menu === 'import'}
                className="text-xs px-2.5 py-2 rounded-lg border border-line bg-surface-2 text-faint hover:text-bright inline-flex items-center gap-1.5">
                <FileUp size={14} strokeWidth={2} /> <span className="hidden sm:inline">Import</span>
              </button>
            )}
            <button type="button" onClick={() => setMenu(m => (m === 'settings' ? null : 'settings'))} aria-expanded={menu === 'settings'} aria-label="Log settings"
              className="text-xs px-2.5 py-2 rounded-lg border border-line bg-surface-2 text-faint hover:text-bright inline-flex items-center gap-1.5">
              <Settings2 size={14} strokeWidth={2} /> <span className="hidden sm:inline">Settings</span>
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg border border-line bg-surface-2 text-faint hover:text-bright">
              <X size={16} strokeWidth={2.25} />
            </button>
            {menu === 'import' && (
              <Popover onClose={() => setMenu(null)}>
                <MenuItem icon={FileUp} onClick={() => { setMenu(null); onImportCsv?.(form.accountId) }}>Tradovate CSV</MenuItem>
                <MenuItem icon={ImageUp} onClick={() => { setMenu(null); setReading(true); setTab('basic') }}>Read a screenshot</MenuItem>
              </Popover>
            )}
            {menu === 'settings' && <SessionSettings profile={profile} onClose={() => setMenu(null)} onSaved={onProfileSaved} />}
          </div>
        </header>

        {/* Tabs: a new trade only. Switching keeps everything typed. */}
        {mode === 'new' && !choosingDraft && (
          <div className="px-4 sm:px-6 pt-3 pb-3 border-b border-line-soft/60">
            <div role="tablist" aria-label="Log Trade sections" className="inline-flex gap-1 p-1 rounded-xl bg-surface-2 border border-line">
              {TABS.map(t => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} disabled={t.soon} onClick={() => setTab(t.id)}
                  title={t.soon ? 'Coming in the next part' : undefined}
                  className={`text-sm px-3 sm:px-4 py-1.5 rounded-lg transition-colors disabled:opacity-40 ${tab === t.id ? 'bg-surface-3 text-bright shadow' : 'text-muted hover:text-faint'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {choosingDraft ? (
            <DraftPrompt drafts={drafts}
              onContinue={(d) => { setForm({ ...emptyForm({ timeZone }), ...d.form }); setDraftId(d.id) }}
              onDelete={(d) => { deleteDraft(d.id); setDrafts(listDrafts()) }}
              onNew={() => setDraftId(newDraftId())} />
          ) : (
            <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] gap-4 px-4 sm:px-6 py-4 sm:py-5">
              <div className="space-y-4 min-w-0">
                {!noTrade && (
                  <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Trade name (optional)" aria-label="Trade name"
                    maxLength={80} className={`md:hidden ${inputCls()}`} />
                )}

                {mode === 'new' && !noTrade && gate && <GateStrip gate={gate} onGoSession={onGoSession} loggingClosed={closedNow} />}
                {mode === 'new' && !noTrade && form.accountId != null && standing?.accountId === form.accountId && (
                  <StandingStrip standing={standing} pricedInput={Boolean(form.pair && form.entryPrice && form.stopLoss && form.lotSize)} onGoAccounts={onGoAccounts} />
                )}
                {reading && <ScreenshotImport onApply={applyExtraction} onDismiss={() => setReading(false)} />}

                {noTrade ? (
                  <NoTradeDayFields value={ntd} set={setN} errors={errors} status={ntdStatus && ntdStatus.date === ntd.date ? ntdStatus : { loading: true }} />
                ) : (mode === 'close' || mode === 'review') ? (
                  <>
                    <LockedCard trade={trade} accountName={accountName} />
                    <ResultCard form={form} set={set} errors={errors} figures={figures} />
                    <FillsCard form={form} set={set} errors={errors} figures={figures} />
                    <ExcursionCard form={form} set={set} errors={errors} profile={profile} onProfileSaved={onProfileSaved} />
                    <EmotionsCard form={form} set={set} profile={profile} onProfileSaved={onProfileSaved} />
                    <GradeCard form={form} set={set} errors={errors} />
                    <NotesCard label="Notes after the trade" value={form.exitNotes} onChange={v => set('exitNotes', v)}
                      placeholder="How did it play out? What would you do the same — or differently?" />
                  </>
                ) : (
                  <>
                    {mode === 'amend' && (
                      <p className="text-sm rounded-xl border border-warn/35 bg-warn-bg/70 px-4 py-3 text-warn/90">
                        <b>This is an amendment.</b> These fields locked when the trade was saved. Each change is recorded with its original value, and the trade is marked as amended.
                      </p>
                    )}
                    <TradeInfoCard form={form} set={set} errors={errors} accounts={mode === 'amend' ? allAccounts : accounts} where={where}
                      onGoAccounts={onGoAccounts} allowCloseDate={mode === 'new'} exact={advanced} />
                    <ExecutionCard form={form} set={set} errors={errors} figures={figures} showExit={mode === 'new'} exact={advanced} />
                    {advanced && mode === 'new' && <FillsCard form={form} set={set} errors={errors} figures={figures} />}
                    {advanced && mode === 'new' && <ExcursionCard form={form} set={set} errors={errors} profile={profile} onProfileSaved={onProfileSaved} />}
                    {advanced && <SetupCard form={form} set={set} profile={profile} onProfileSaved={onProfileSaved} />}
                    {advanced && <EmotionsCard form={form} set={set} profile={profile} onProfileSaved={onProfileSaved} />}
                    <GradeCard form={form} set={set} errors={errors} />
                    <NotesCard value={form.notes} onChange={v => set('notes', v)} />
                    {mode === 'amend' && (
                      <section className="card p-4 sm:p-5 space-y-2">
                        <label className="text-[11px] font-medium text-gray-400 uppercase tracking-wider" htmlFor="lt-reason">Reason for amendment *</label>
                        <input id="lt-reason" value={reason} onChange={e => { setReason(e.target.value); setErrors(x => { const n = { ...x }; delete n.reason; return n }) }}
                          placeholder="e.g. Typed the stop wrong" className={inputCls(errors.reason)} />
                        {errors.reason && <span className="text-xs text-red-400">{errors.reason}</span>}
                      </section>
                    )}
                  </>
                )}

                {refusal && (
                  <RefusalPanel refusal={refusal} saving={saving} onBack={() => setRefusal(null)}
                    onLogAsBreak={() => save({ acknowledgeRuleBreak: true })} onGoSession={onGoSession} />
                )}
              </div>
              <aside className="lg:sticky lg:top-0 self-start space-y-3 min-w-0">
                {noTrade
                  ? <Pictures value={ntd.screenshots} onChange={v => setN('screenshots', v)} />
                  : <Pictures value={form.screenshots} onChange={v => set('screenshots', v)} />}
              </aside>
            </div>
          )}
        </div>

        {/* Save: always in reach, on a phone too. */}
        {!choosingDraft && (
          <footer className="border-t border-line-soft bg-ink/95 px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3 flex items-center gap-3">
            <div className="flex-1 min-w-0 text-xs">
              {error && <p className="text-loss/90">{error}</p>}
              {!error && errorCount > 0 && <p className="text-loss/90">Fix the {errorCount === 1 ? 'highlighted field' : `${errorCount} highlighted fields`}.</p>}
              {!error && !errorCount && noTrade && <p className="text-muted hidden sm:block">A day with no trade, on purpose. It does not count against any limit.</p>}
              {!error && !errorCount && mode === 'new' && !noTrade && (
                <p className="text-muted hidden sm:block">
                  {closedNow ? 'Saved as closed, marked as logged after the close.' : 'No exit price: saved as an open trade, and its pre-trade fields lock.'}
                  {draftNote ? ` ${draftNote}` : draftId ? ' Draft kept on this device.' : ''}
                </p>
              )}
            </div>
            <button type="button" onClick={() => save()} disabled={saving || Boolean(refusal)}
              className="shrink-0 w-full sm:w-auto px-6 py-3 rounded-xl bg-violet text-white font-semibold hover:brightness-110 disabled:opacity-50 shadow-[0_10px_30px_-12px_rgb(90_84_232/0.85)] transition max-sm:flex-[2]">
              {saveLabel}
            </button>
          </footer>
        )}
      </div>
    </div>,
    document.body,
  )
}

function Popover({ onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose() }
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [onClose])
  return <div ref={ref} className="absolute right-0 top-full mt-2 z-10 card p-1.5 min-w-52 shadow-2xl">{children}</div>
}

function MenuItem({ icon: Icon, onClick, children }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-faint hover:bg-surface-2 hover:text-bright">
      <Icon size={15} strokeWidth={2} /> {children}
    </button>
  )
}

// Session windows, Chicago time, saved to the trader's profile.
function SessionSettings({ profile, onClose, onSaved }) {
  const [windows, setWindows] = useState(() => effectiveWindows(profile?.sessionWindows))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const setW = (k, side, v) => setWindows(w => ({ ...w, [k]: { ...w[k], [side]: v } }))
  const save = async () => {
    setSaving(true); setError(null)
    try { onSaved?.(await profileApi.save({ sessionWindows: windows })); onClose() } catch (err) { setError(err.message) } finally { setSaving(false) }
  }
  return (
    <Popover onClose={onClose}>
      <div className="p-2.5 space-y-3 w-72">
        <div>
          <p className="text-sm font-semibold text-bright">Session windows</p>
          <p className="text-xs text-muted">Chicago time. An entry inside a window is tagged with that session.</p>
        </div>
        {SESSIONS.filter(s => s.value !== 'none').map(s => (
          <div key={s.value} className="flex items-center gap-2">
            <span className="text-sm text-faint w-16">{s.label}</span>
            <input type="time" value={windows[s.value].start} onChange={e => setW(s.value, 'start', e.target.value)} aria-label={`${s.label} start`} className={`${inputCls()} py-1.5 [color-scheme:dark]`} />
            <span className="text-muted">–</span>
            <input type="time" value={windows[s.value].end} onChange={e => setW(s.value, 'end', e.target.value)} aria-label={`${s.label} end`} className={`${inputCls()} py-1.5 [color-scheme:dark]`} />
          </div>
        ))}
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex items-center gap-2">
          <button type="button" onClick={save} disabled={saving} className="px-3 py-1.5 rounded-lg bg-violet text-white text-sm font-semibold disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={() => setWindows(DEFAULT_SESSION_WINDOWS)} className="px-2 py-1.5 text-xs text-muted hover:text-bright">Reset to defaults</button>
        </div>
      </div>
    </Popover>
  )
}

function DraftPrompt({ drafts, onContinue, onDelete, onNew }) {
  const when = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="min-h-full flex items-center justify-center p-4">
      <div className="card p-5 sm:p-6 w-full max-w-md space-y-4">
        <FileClock size={22} strokeWidth={1.75} className="text-violet-soft" />
        <div>
          <h3 className="text-lg font-semibold text-bright">Continue a draft?</h3>
          <p className="text-sm text-muted">You started {drafts.length === 1 ? 'a trade' : 'trades'} on this device and did not save.</p>
        </div>
        <ul className="space-y-2">
          {drafts.map(d => (
            <li key={d.id} className="rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-bright truncate">{d.form.name || d.form.pair || 'Untitled trade'} · {d.form.date}</p>
                <p className="text-xs text-muted">{filledCount(d.form)} field{filledCount(d.form) === 1 ? '' : 's'} filled · changed {when(d.updatedAt)}{d.picturesDropped ? ' · pictures not kept' : ''}</p>
              </div>
              <button type="button" onClick={() => onContinue(d)} className="text-sm px-3 py-1.5 rounded-lg bg-violet text-white font-semibold hover:brightness-110">Continue</button>
              <button type="button" onClick={() => onDelete(d)} aria-label="Delete draft" className="p-1.5 rounded-lg text-muted hover:text-loss"><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onNew} className="w-full py-2.5 rounded-xl border border-line bg-surface-2 text-faint hover:text-bright">Start a new trade</button>
        <p className="text-xs text-muted">A new trade keeps these drafts for later.</p>
      </div>
    </div>
  )
}
