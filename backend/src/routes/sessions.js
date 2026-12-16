import { Router } from 'express'
import prisma from '../prisma/client.js'
import {
  nextDate, resolveTimezone, effectiveMinSleep,
  readinessVerdict, validateReadiness, coerceReadiness,
  validatePlan, coercePlan, validateClose, serializeSession, serializeGate,
} from '../domain/session.js'
import { validateCharts, MAX_CHARTS } from '../domain/charts.js'
import { accountAllowed, parseAccountId, parseId } from './ownership.js'
import { accountKeyOf, governingPlan, tradesUnder } from './sessionGate.js'
import { tradingDay } from '../domain/tradingDay.js'

const router = Router()

const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

function rejectInvalid(res, errors) {
  return res.status(400).json({
    error: errors.map(e => e.message).join(' '),
    fieldErrors: errors,
  })
}

const withAccount = { account: { select: { id: true, name: true } }, accountTrades: true }

// The trading day a request is about — it rolls over at 5 pm Chicago, so
// an evening Asia session plans for tomorrow — and the trader's own zone for
// showing times. The profile's pinned zone wins over the browser's: a trader
// who travels decides which clock their journal is read in.
async function dayContext(userId, browserTimezone) {
  const profile = await prisma.profile.findUnique({ where: { userId } })
  const timezone = resolveTimezone(profile?.timezone, browserTimezone)
  const today = tradingDay(new Date())
  return { profile, timezone, today }
}

const accountsOf = (userId) => prisma.account.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })

// Each account's count under an all-accounts plan. Today's plan lists every
// active account, used or not; a past day lists only the accounts that
// traded. Trades logged with no account appear when there are any.
function usageOf(session, accounts, { includeIdle }) {
  if (!session?.allAccounts) return null
  const rows = accounts
    .map(a => ({ accountId: a.id, name: a.name, status: a.status, tradesLogged: tradesUnder(session, a.id) }))
    .filter(r => r.tradesLogged > 0 || (includeIdle && r.status === 'active'))
  const none = tradesUnder(session, 0)
  if (none > 0) rows.push({ accountId: null, name: 'No account', status: 'active', tradesLogged: none })
  return rows
}

const present = (session, accounts, { includeIdle = true, summary = false } = {}) =>
  serializeSession(session, { summary, usage: usageOf(session, accounts, { includeIdle }) })

// Readiness belongs to the person, not the account. A no-trade day recorded
// on any plan that day — including a per-account plan from before plans
// covered every account — stands for the whole day.
function blockedName(plans) {
  const blocked = plans.find(p => p.status === 'blocked')
  if (!blocked) return null
  return blocked.allAccounts ? 'all accounts' : (blocked.account?.name ?? 'another account')
}

// GET /api/sessions/today?timezone=[&accountId=] — today's plan with each
// account's trades, and, when accountId is given (empty for "no account"),
// the plan as it applies to that account for the entry screen.
router.get('/today', handle(async (req, res) => {
  const forAccount = Object.prototype.hasOwnProperty.call(req.query, 'accountId')
  const accountId = parseAccountId(req.query.accountId)
  if (Number.isNaN(accountId)) return res.status(400).json({ error: 'Invalid account' })
  if (!(await accountAllowed(accountId, req.userId))) return res.status(400).json({ error: 'Invalid account' })

  const { profile, timezone, today } = await dayContext(req.userId, req.query.timezone)
  const [plans, anyEarlier, accounts] = await Promise.all([
    prisma.tradingSession.findMany({ where: { userId: req.userId, sessionDate: today }, include: withAccount, orderBy: { openedAt: 'asc' } }),
    prisma.tradingSession.findFirst({ where: { userId: req.userId, sessionDate: { lte: today } }, select: { id: true } }),
    accountsOf(req.userId),
  ])
  const shared = plans.find(p => p.allAccounts) ?? null
  const key = accountKeyOf(accountId)
  const governing = governingPlan(plans, key)

  res.json({
    today,
    timezone,
    session: present(shared, accounts),
    // Plans written per account before one plan covered them all. Only ever
    // non-empty on the day that change arrived.
    earlierPlans: plans.filter(p => !p.allAccounts).map(p => present(p, accounts)),
    ...(forAccount ? { gate: serializeGate(governing, tradesUnder(governing, key)) } : {}),
    // Whether today's trades are checked at all. False until the first plan
    // is ever written — see evaluateTrade.
    gateActive: Boolean(anyEarlier),
    minSleepHours: effectiveMinSleep(profile),
    blockedElsewhere: shared ? null : blockedName(plans),
  })
}))

// GET /api/sessions — recent days, newest first.
router.get('/', handle(async (req, res) => {
  const [sessions, accounts] = await Promise.all([
    prisma.tradingSession.findMany({
      where: { userId: req.userId },
      include: withAccount,
      orderBy: [{ sessionDate: 'desc' }, { openedAt: 'desc' }],
      // ?all=true is the export: every row, not the recent screenful.
      ...(req.query.all === 'true' ? {} : { take: 90 }),
    }),
    accountsOf(req.userId),
  ])
  res.json(sessions.map(s => present(s, accounts, { includeIdle: false, summary: true })))
}))

// POST /api/sessions — write the day's plan, for every account. Readiness
// first: if it fails, the day is recorded as blocked and no plan is asked
// for. If it passes, the full plan is required. Either way the row is final.
router.post('/', handle(async (req, res) => {
  const { profile, timezone, today } = await dayContext(req.userId, req.body.timezone)

  // A plan can be written the night before. It cannot be written for a day
  // that has already gone — that is a diary entry, not a plan.
  const sessionDate = req.body.sessionDate ?? today
  if (sessionDate !== today && sessionDate !== nextDate(today)) {
    return rejectInvalid(res, [{
      field: 'sessionDate',
      message: `A plan is written for today (${today}) or tomorrow. Not for a day that has already happened.`,
    }])
  }

  const readiness = coerceReadiness(req.body)
  const readinessErrors = validateReadiness(readiness)
  if (readinessErrors.length) return rejectInvalid(res, readinessErrors)

  const sameDay = await prisma.tradingSession.findMany({ where: { userId: req.userId, sessionDate }, include: withAccount })
  if (sameDay.some(p => p.allAccounts)) return alreadyWritten(res, sessionDate)

  const minSleepHoursApplied = effectiveMinSleep(profile)
  const verdict = readinessVerdict(readiness, minSleepHoursApplied, { blockedElsewhere: blockedName(sameDay) })

  let plan = { marketSession: null, bias: null, wantToSee: null, noTradeIf: null, scenarios: null, maxTrades: null }
  if (verdict.status === 'open') {
    plan = coercePlan(req.body)
    const planErrors = validatePlan(plan)
    if (planErrors.length) return rejectInvalid(res, planErrors)
  }

  try {
    const session = await prisma.tradingSession.create({
      data: {
        userId: req.userId,
        accountId: null,
        allAccounts: true,
        sessionDate,
        timezone,
        ...readiness,
        minSleepHoursApplied,
        ...plan,
        status: verdict.status,
        blockedReasons: verdict.reasons,
      },
      include: withAccount,
    })
    res.status(201).json(present(session, await accountsOf(req.userId)))
  } catch (err) {
    // The partial unique index: another save of the same day won the race.
    if (err?.code === 'P2002') return alreadyWritten(res, sessionDate)
    throw err
  }
}))

function alreadyWritten(res, sessionDate) {
  return res.status(409).json({
    error: `The plan for ${sessionDate} is already written, and a plan is locked once written.`,
  })
}

// POST /api/sessions/:id/screenshots — add charts to an open day's plan. Add
// only: the text of a plan is locked, and the evidence behind it can grow but
// not shrink.
router.post('/:id/screenshots', handle(async (req, res) => {
  const session = await prisma.tradingSession.findFirst({ where: { id: parseId(req.params.id) ?? -1, userId: req.userId } })
  if (!session) return res.status(404).json({ error: 'Session not found' })
  if (session.status !== 'open') {
    return res.status(409).json({ error: `Charts can be added while the day is open. This session is ${session.status}.` })
  }
  const added = Array.isArray(req.body.screenshots) ? req.body.screenshots : []
  if (!added.length) return rejectInvalid(res, [{ field: 'screenshots', message: 'No chart was sent.' }])
  const errors = validateCharts([...session.screenshots, ...added])
  if (errors.length) {
    return rejectInvalid(res, session.screenshots.length + added.length > MAX_CHARTS
      ? [{ field: 'screenshots', message: `A plan holds at most ${MAX_CHARTS} charts; this one has ${session.screenshots.length}.` }]
      : errors)
  }
  const updated = await prisma.tradingSession.update({
    where: { id: session.id },
    data: { screenshots: { push: added } },
    include: withAccount,
  })
  res.json(present(updated, await accountsOf(req.userId)))
}))

// POST /api/sessions/:id/close — the post-session review. Only an open day can
// be closed; a blocked day was never open, and it is already its own outcome.
router.post('/:id/close', handle(async (req, res) => {
  const session = await prisma.tradingSession.findFirst({
    where: { id: parseId(req.params.id) ?? -1, userId: req.userId },
  })
  if (!session) return res.status(404).json({ error: 'Session not found' })
  if (session.status !== 'open') {
    return res.status(409).json({ error: `This session is ${session.status} and cannot be closed.` })
  }

  const errors = validateClose(req.body)
  if (errors.length) return rejectInvalid(res, errors)

  const review = typeof req.body.review === 'string' && req.body.review.trim() ? req.body.review.trim() : null
  const closed = await prisma.tradingSession.update({
    where: { id: session.id },
    data: { status: 'closed', closedAt: new Date(), followedPlan: req.body.followedPlan, review },
    include: withAccount,
  })
  res.json(present(closed, await accountsOf(req.userId)))
}))

export default router
