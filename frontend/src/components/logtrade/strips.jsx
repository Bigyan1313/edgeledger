import { ArrowRight, Lock, OctagonX, ShieldAlert, TriangleAlert } from 'lucide-react'
import { sessionLabel } from '../../api/sessions.js'
import { money } from '../../utils/money.js'

// Where today stands for the selected account, in one line — plus the
// trader's own no-trade condition while it still applies. This is the moment
// the plan was written for.
export function GateStrip({ gate, onGoSession, loggingClosed = false }) {
  if (!gate) return null
  const { gateActive } = gate
  const session = gate.gate
  const link = (
    <button type="button" onClick={onGoSession}
      className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline">
      {session ? 'Open plan' : 'Write the plan'} <ArrowRight size={13} strokeWidth={2.25} />
    </button>
  )

  if (!session && gate.blockedElsewhere) {
    return (
      <div className="rounded-xl border border-loss/40 bg-loss-bg/70 px-4 py-2.5 text-sm text-loss/90 flex items-center gap-2">
        <OctagonX size={15} strokeWidth={2.25} />No-trade day — recorded on {gate.blockedElsewhere}. That holds for every account.
      </div>
    )
  }
  if (!session && !gateActive) {
    return (
      <div className="rounded-xl border border-line bg-surface-2/60 px-4 py-2.5 text-sm text-muted flex items-center justify-between gap-3">
        <span>No session plan yet. Writing one before the open turns on the 2-trade limit.</span>
        <span className="text-violet-soft">{link}</span>
      </div>
    )
  }
  // No plan today: a warning, not a refusal. The trade saves, tagged "no plan".
  if (!session) {
    return (
      <div className="rounded-xl border border-warn/40 bg-warn-bg/70 px-4 py-2.5 text-sm text-warn/90 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2"><TriangleAlert size={15} strokeWidth={2.25} className="shrink-0" />No session plan for today. You can save it — it is tagged "no plan".</span>
        {link}
      </div>
    )
  }
  if (loggingClosed && (session.status !== 'open' || !session.canTrade)) {
    return (
      <div className="rounded-xl border border-warn/40 bg-warn-bg/70 px-4 py-2.5 text-sm text-warn/90 flex items-center gap-2">
        <TriangleAlert size={15} strokeWidth={2.25} className="shrink-0" />
        {session.status === 'blocked' ? 'Today is a no-trade day.' : session.status === 'closed' ? "Today's session is closed." : 'This account has used its trades today.'}
        {' '}Logged after the close, it is saved with the broken rule recorded on it.
      </div>
    )
  }
  if (session.status === 'blocked') {
    return (
      <div className="rounded-xl border border-loss/40 bg-loss-bg/70 px-4 py-2.5 text-sm text-loss/90 flex items-center gap-2">
        <OctagonX size={15} strokeWidth={2.25} />No-trade day. {session.blockedReasons[0]}
      </div>
    )
  }
  if (session.status === 'closed') {
    return (
      <div className="rounded-xl border border-warn/30 bg-warn-bg/60 px-4 py-2.5 text-sm text-warn/90">
        Today's session is closed. No more trades today.
      </div>
    )
  }
  if (!session.canTrade) {
    return (
      <div className="rounded-xl border border-loss/40 bg-loss-bg/70 px-4 py-2.5 text-sm text-loss/90 flex items-center gap-2">
        <OctagonX size={15} strokeWidth={2.25} />
        Limit reached on this account — {session.tradesLogged} of {session.maxTrades} trades used. It is done for today.
      </div>
    )
  }
  return (
    <div className="rounded-xl border border-violet/30 bg-violet/10 px-4 py-3 text-sm space-y-1.5">
      <div className="flex items-start justify-between gap-3 text-violet-soft">
        <span className="flex items-start gap-2 font-medium min-w-0">
          <Lock size={14} strokeWidth={2.25} className="mt-0.5 shrink-0" />
          {/* One text run, so a phone wraps it as a sentence, not as columns. */}
          <span>
            {sessionLabel(session.marketSession) ? `${sessionLabel(session.marketSession)} plan` : 'Plan'} locked · <span className="tnum">{session.tradesRemaining} of {session.maxTrades}</span> trade{session.maxTrades === 1 ? '' : 's'} left on this account today
          </span>
        </span>
        {link}
      </div>
      <p className="text-faint"><span className="text-loss/90 font-medium">No trade if:</span> {session.noTradeIf}</p>
    </div>
  )
}

// Distance to losing the account, and what the trade being typed would leave.
// It informs; the session gate is what refuses.
export function StandingStrip({ standing, pricedInput, onGoAccounts }) {
  const setRules = (
    <button type="button" onClick={onGoAccounts} className="shrink-0 font-semibold text-violet-soft underline-offset-2 hover:underline">
      Set loss rules
    </button>
  )
  if (!standing.configured || standing.status === 'no_rules') {
    return (
      <div className="rounded-xl border border-line bg-surface-2/60 px-4 py-2.5 text-sm text-muted flex items-center justify-between gap-3">
        <span>{standing.configured ? `Balance ${money(standing.balance)}. ` : ''}Add this account's loss rules to see how far it is from being lost.</span>
        {setRules}
      </div>
    )
  }

  const limitName = standing.binding === 'daily' ? 'the daily loss limit' : 'the drawdown floor'
  const danger = standing.status === 'breached' || standing.status === 'danger'
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm space-y-1 ${danger ? 'border-loss/50 bg-loss-bg/80' : 'border-line bg-surface-2/60'}`}>
      <p className={`flex items-center gap-2 font-medium tnum ${danger ? 'text-loss' : 'text-bright'}`}>
        <ShieldAlert size={14} strokeWidth={2.25} />
        {standing.status === 'breached'
          ? <>Past {limitName} by {money(-standing.room)}. By the firm's rules this account may already be lost.</>
          : <>{money(standing.room)} to {limitName}</>}
      </p>
      {standing.status !== 'breached' && (
        <p className="text-faint tnum">
          {standing.binding === 'daily' && standing.distanceToFloor != null && <>{money(standing.distanceToFloor)} above the drawdown floor. </>}
          {standing.binding === 'drawdown' && standing.dailyRemaining != null && <>{money(standing.dailyRemaining)} left today. </>}
          {standing.openRisk > 0 && <>Open stops risk {money(standing.openRisk)}. </>}
        </p>
      )}
      {standing.plannedRisk != null && (
        <p className={`tnum ${standing.roomAfterPlanned <= 0 ? 'text-loss font-semibold' : 'text-faint'}`}>
          {standing.roomAfterPlanned <= 0
            ? <>This trade risks {money(standing.plannedRisk)} — more than is left. If it stops out, it could take the account.</>
            : <>This trade risks {money(standing.plannedRisk)} → {money(standing.roomAfterPlanned)} left if every stop hits.</>}
        </p>
      )}
      {standing.plannedRisk == null && pricedInput && (
        <p className="text-muted">Risk can't be priced for this symbol, so it isn't counted here.</p>
      )}
    </div>
  )
}

// The refusal. It shows the rule broken and the trader's own words from before
// the open, and offers exactly two ways forward: do not log it, or log it as
// the rule break it was. There is no third button that makes the rule go away.
export function RefusalPanel({ refusal, saving, onBack, onLogAsBreak, onGoSession }) {
  const { violations, session } = refusal
  return (
    <div className="rounded-2xl border border-loss/50 bg-loss-bg/80 p-5 space-y-4">
      <p className="text-base font-semibold text-loss flex items-center gap-2">
        <OctagonX size={18} strokeWidth={2.25} /> Not logged — this breaks today's plan.
      </p>
      <ul className="text-sm text-loss/90 space-y-1 list-disc pl-5">
        {violations.map(v => <li key={v.code}>{v.message}</li>)}
      </ul>
      {session?.noTradeIf && (
        <blockquote className="border-l-2 border-loss/60 pl-3 text-sm text-bright">
          <span className="block text-xs text-muted mb-0.5">Your rule, written before the open:</span>
          {session.noTradeIf}
        </blockquote>
      )}
      {!session && (
        <button type="button" onClick={onGoSession}
          className="text-sm text-violet-soft hover:text-bright inline-flex items-center gap-1 transition-colors">
          Write today's plan first <ArrowRight size={13} strokeWidth={2.25} />
        </button>
      )}
      <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
        <button type="button" onClick={onBack}
          className="py-2.5 rounded-xl bg-surface-2 border border-line text-bright font-semibold hover:bg-surface-3 transition-colors">
          Don't take it
        </button>
        <button type="button" disabled={saving} onClick={onLogAsBreak}
          className="py-2.5 rounded-xl border border-loss/50 text-loss/90 text-sm hover:bg-loss/15 disabled:opacity-50 transition-colors">
          {saving ? 'Logging…' : 'Already taken — log it as a rule break'}
        </button>
      </div>
      <p className="text-xs text-muted">
        Logging it as a rule break keeps the trade in your journal with the broken rule marked on it,
        permanently. That record is the point — a trade left out of the journal teaches nothing.
      </p>
    </div>
  )
}

