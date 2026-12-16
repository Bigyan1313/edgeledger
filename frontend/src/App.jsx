import { useState, useEffect } from 'react'
import { tradesApi } from './api/trades.js'
import { accountsApi } from './api/accounts.js'
import { profileApi } from './api/profile.js'
import { reviewsApi } from './api/reviews.js'
import { useAuth } from './auth/useAuth.js'
import Nav from './components/Nav.jsx'
import LogTradePanel from './components/logtrade/LogTradePanel.jsx'
import { detectTimezone } from './constants/trade.js'
import TradeTable from './components/TradeTable.jsx'
import AmendmentHistory from './components/AmendmentHistory.jsx'
import Dashboard from './components/Dashboard.jsx'
import Calculators from './components/Calculators.jsx'
import Profile from './components/Profile.jsx'
import SessionPlan from './components/SessionPlan.jsx'
import PriceActionReview from './components/PriceActionReview.jsx'
import EdgeChat from './components/EdgeChat.jsx'
import Accounts from './components/Accounts.jsx'
import { isHiddenAccount } from './constants/accounts.js'
import Home from './components/Home.jsx'
import TradovateImport from './components/TradovateImport.jsx'
import { FileUp } from 'lucide-react'
import AuthScreen from './components/AuthScreen.jsx'
import WakingScreen from './components/WakingScreen.jsx'
import { selectExportRows } from './utils/csv.js'
import ExportButtons from './components/ExportButtons.jsx'

export default function App() {
  const { user, logout } = useAuth()
  // Home first: the day at a glance, and where the logo leads.
  const [tab, setTab] = useState('home')
  const [trades, setTrades] = useState([])
  const [accounts, setAccounts] = useState([])
  const [profile, setProfile] = useState(null)

  // Task 8: v1 rows stay out of every view until asked for, by name.
  const [includeLegacy, setIncludeLegacy] = useState(false)

  // The Log Trade panel, over whatever page is open: a new trade, or one of
  // the three things that can be done to an existing one — closing and
  // editing the result touch Stage B, amending touches the locked Stage A
  // fields and leaves a record. { mode, trade, accountId } or null.
  const [logPanel, setLogPanel] = useState(null)
  const [toast, setToast] = useState(null)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  // Read-only view of a trade's audit trail. Not part of clearWork() — it is a
  // lookup, not an edit in progress.
  const [amendmentsTrade, setAmendmentsTrade] = useState(null)

  const [importing, setImporting] = useState(false)
  const [importAccountId, setImportAccountId] = useState(null)

  // The account being worked on, shared by the Session and Log Trade tabs so
  // "Log" beside an account on the day's plan opens the entry form on it.
  const [activeAccountId, setActiveAccountId] = useState(null)

  // Whether today's price action review is open and unwritten — the dot on
  // the Review tab. Checked on load, on every tab change, and after a save,
  // so it appears once the window opens without needing a reload.
  const [reviewDue, setReviewDue] = useState(false)
  const [reviewCheck, setReviewCheck] = useState(0)
  useEffect(() => {
    if (!user) return
    let cancelled = false
    reviewsApi.today()
      .then(d => { if (!cancelled) setReviewDue(d.recentDays[0]?.status === 'due') })
      .catch(() => {})
    return () => { cancelled = true }
  }, [user, reviewCheck])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Load this user's trades + accounts on login, and again whenever the legacy
  // filter changes — v1 rows are excluded server-side, so the toggle is a
  // refetch rather than a client-side filter.
  //
  // `loading` is only ever set false here: it gates the cold-start screen, which
  // belongs to the first load alone. Flipping the toggle updates the list in
  // place instead of blanking the app.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    Promise.all([tradesApi.list({ includeLegacy }), accountsApi.list(), profileApi.get()])
      .then(([t, a, p]) => {
        if (cancelled) return
        setTrades(t); setAccounts(a); setProfile(p); setError(null)
      })
      .catch(err => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [user, includeLegacy])

  // Create an account, add it to state, and return it (so the form can select it).
  const handleAddAccount = async (data) => {
    const acct = await accountsApi.create(data)
    setAccounts(prev => [...prev, acct])
    return acct
  }

  // Not logged in → show the auth screen, nothing else.
  if (!user) return <AuthScreen />

  // First data load (can be a ~30-60s Render cold start) → balloon ride.
  if (loading) return <WakingScreen />

  // A trade saved from the panel: new ones join the list, edited ones replace
  // their row. The panel closes and the page underneath stays where it was.
  const handleSaved = (saved) => {
    setTrades(prev => (prev.some(t => t.id === saved.id) ? prev.map(t => (t.id === saved.id ? saved : t)) : [saved, ...prev]))
    const verb = { new: saved.entryStage === 'complete' ? 'Closed trade saved' : 'Open trade saved', close: 'Trade closed', review: 'Result saved', amend: 'Amendment saved' }[logPanel?.mode] ?? 'Saved'
    setLogPanel(null)
    setToast(`${verb} — ${saved.pair}.`)
  }

  const openLog = (accountId) => {
    if (accountId !== undefined) setActiveAccountId(accountId)
    setLogPanel({ mode: 'new', trade: null, accountId: accountId !== undefined ? accountId : activeAccountId })
  }
  const startClose = (trade) => setLogPanel({ mode: 'close', trade })
  const startReview = (trade) => setLogPanel({ mode: 'review', trade })
  // The list payload omits screenshots (they're heavy), so fetch the full record
  // before opening the panel on an existing trade — otherwise saving would drop
  // the images that were never loaded. Falls back to the list row if the fetch fails.
  const withFull = async (trade) => { try { return await tradesApi.get(trade.id) } catch { return trade } }
  const startAmend = async (trade) => setLogPanel({ mode: 'amend', trade: await withFull(trade) })

  // "Log" opens the panel over the current page rather than changing pages.
  const handleNavChange = (newTab) => {
    if (newTab === 'log') { openLog(); return }
    setReviewCheck(c => c + 1)
    setTab(newTab)
  }

  // Hidden accounts (blown, not in use) stay out of everything that picks an
  // account for new work. History, the stats and the import still see them.
  const activeAccounts = accounts.filter(a => !isHiddenAccount(a))
  const workingAccountId = activeAccounts.some(a => a.id === activeAccountId) ? activeAccountId : null
  const updateAccount = (a) => setAccounts(prev => prev.map(x => (x.id === a.id ? a : x)))
  const openImport = (accountId) => { setImportAccountId(accountId ?? null); setImporting(true) }

  const handleDeleted = (id) => {
    setTrades(prev => prev.filter(t => t.id !== id))
  }

  const openCount = trades.filter(t => t.entryStage === 'pending_exit').length
  const exportableCount = selectExportRows(trades, { includeLegacy }).length


  return (
    <div className="min-h-screen bg-ink text-bright">
      <Nav active={tab} onChange={handleNavChange} user={{ ...user, displayName: profile?.displayName ?? user.displayName }} onLogout={logout} openCount={openCount} reviewDue={reviewDue} />

      {/* The v2 trade table carries more columns than v1 did — broker linkage,
          both setup axes, stage, flags — so History gets a wider column than the
          rest of the app rather than scrolling its actions off the edge. */}
      {/* On a phone the bottom bar and the Ask Edge button sit over the end of
          the page, so it gets room to scroll clear of both. */}
      <main className={`${tab === 'history' ? 'max-w-7xl' : 'max-w-5xl'} mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-40 sm:pb-24`}>
        {error && (
          <div className="rounded-xl border border-loss/40 bg-loss-bg/80 px-4 py-3 text-loss/90 text-sm">
            {error}
          </div>
        )}

        {!error && (
          <>
            {tab === 'home' && (
              <Home user={user} profile={profile} accounts={activeAccounts} trades={trades} onGo={handleNavChange} />
            )}

            {tab === 'dashboard' && <Dashboard trades={trades} accounts={accounts} onGo={handleNavChange} />}

            {tab === 'history' && (
              <div>
                <div className="flex items-center justify-between gap-3 mb-6 flex-wrap">
                  <h2 className="text-xl font-semibold text-bright tracking-tight">Trade History</h2>
                  <div className="flex items-center gap-4 flex-wrap">
                    <button type="button" onClick={() => openImport(workingAccountId)}
                      className="text-sm px-3 py-2 rounded-xl border border-violet/40 bg-violet/15 text-violet-soft hover:bg-violet/25 transition-colors inline-flex items-center gap-1.5">
                      <FileUp size={14} strokeWidth={2} />Import Tradovate
                    </button>
                    <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-400">
                      <input
                        type="checkbox"
                        checked={includeLegacy}
                        onChange={e => setIncludeLegacy(e.target.checked)}
                        className="w-4 h-4 rounded accent-violet"
                      />
                      <span title="v1 rows have no broker position ID and cannot be joined to execution data.">
                        Include v1 rows
                      </span>
                    </label>
                    <ExportButtons trades={trades} includeLegacy={includeLegacy} exportableCount={exportableCount} />
                  </div>
                </div>

                {includeLegacy && (
                  <div className="rounded-xl border border-warn/30 bg-warn-bg/60 px-4 py-3 text-warn/90 text-sm mb-4">
                    Showing v1 rows. They have no broker position ID, so they cannot be matched to
                    execution data — they are kept as a record, not as analysable data, and the
                    export marks them <code className="text-amber-200">schema_version=1</code>.
                  </div>
                )}

                <TradeTable
                  trades={trades}
                  onDeleted={handleDeleted}
                  onClose={async (t) => startClose(await withFull(t))}
                  onReview={async (t) => startReview(await withFull(t))}
                  onAmend={startAmend}
                  onShowAmendments={setAmendmentsTrade}
                />
              </div>
            )}

            {tab === 'session' && (
              <SessionPlan
                accounts={activeAccounts}
                onManageAccounts={() => handleNavChange('accounts')}
                onGoLog={openLog}
              />
            )}

            {tab === 'review' && <PriceActionReview onChanged={() => setReviewCheck(c => c + 1)} />}

            {tab === 'calc' && <Calculators defaultRiskPercent={profile?.defaultRiskPercent} />}

            {tab === 'accounts' && <Accounts accounts={accounts} onAdd={handleAddAccount} onUpdated={updateAccount} />}

            {tab === 'profile' && <Profile onSaved={setProfile} />}
          </>
        )}
      </main>

      <EdgeChat />

      {importing && (
        <TradovateImport
          accounts={accounts}
          initialAccountId={importAccountId}
          onClose={() => setImporting(false)}
          onApplied={() => tradesApi.list({ includeLegacy }).then(setTrades).catch(() => {})}
        />
      )}

      {logPanel && (
        <LogTradePanel
          key={`${logPanel.mode}-${logPanel.trade?.id ?? 'new'}`}
          mode={logPanel.mode}
          trade={logPanel.trade}
          accounts={activeAccounts}
          allAccounts={accounts}
          profile={profile}
          timeZone={profile?.timezone || detectTimezone()}
          initialAccountId={activeAccounts.some(a => a.id === logPanel.accountId) ? logPanel.accountId : null}
          onClose={() => setLogPanel(null)}
          onSaved={handleSaved}
          onSavedNoTradeDay={(d) => { setLogPanel(null); setToast(`No trade day saved — ${d.date}.`) }}
          onImportCsv={(accountId) => { setLogPanel(null); openImport(accountId) }}
          onGoSession={() => { setLogPanel(null); handleNavChange('session') }}
          onGoAccounts={() => { setLogPanel(null); handleNavChange('accounts') }}
          onProfileSaved={setProfile}
        />
      )}

      {toast && (
        <div role="status" className="fixed z-50 left-1/2 -translate-x-1/2 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] sm:bottom-auto sm:top-5 rounded-xl border border-gain/40 bg-gain-bg/95 px-4 py-2.5 text-sm text-gain shadow-2xl">
          {toast}
        </div>
      )}

      {amendmentsTrade && (
        <AmendmentHistory trade={amendmentsTrade} onClose={() => setAmendmentsTrade(null)} />
      )}
    </div>
  )
}
