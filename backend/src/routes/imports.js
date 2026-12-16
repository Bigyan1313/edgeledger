import { Router } from 'express'
import prisma from '../prisma/client.js'
import { readExport, buildTrades, matchTrades } from '../domain/tradovate.js'
import { validateStageB } from '../domain/validation.js'
import { computeDataQualityFlags } from '../domain/dataQuality.js'
import { isValidTimezone } from '../domain/profile.js'
import { parseAccountId, accountAllowed } from './ownership.js'
import { localDate, resolveTimezone, evaluateTrade, describeViolations } from '../domain/session.js'
import { accountKeyOf, governingPlan, tradesUnder, countTrade } from './sessionGate.js'

const router = Router()
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const MAX_CSV_CHARS = 2_000_000
const DAY_MS = 24 * 60 * 60 * 1000

// Reads the export and matches it against this user's journal. Shared by
// preview and apply, so apply acts on what it works out itself — never on a
// list of closes the browser says it was shown.
async function analyse(userId, body) {
  const timezone = String(body.timezone ?? '').trim()
  if (!isValidTimezone(timezone)) {
    return { status: 400, body: { error: 'Choose the timezone your Tradovate platform shows times in, e.g. America/Chicago.', fieldErrors: [{ field: 'timezone', message: 'Not a valid IANA timezone.' }] } }
  }
  if (typeof body.csv !== 'string' || !body.csv.trim()) {
    return { status: 400, body: { error: 'No file content was sent.' } }
  }
  if (body.csv.length > MAX_CSV_CHARS) {
    return { status: 400, body: { error: 'That file is too large. Export a shorter date range.' } }
  }
  const accountId = parseAccountId(body.accountId)
  if (Number.isNaN(accountId) || !(await accountAllowed(accountId, userId))) {
    return { status: 400, body: { error: 'Invalid account' } }
  }

  const read = readExport(body.csv, { timeZone: timezone })
  if (read.error) return { status: 400, body: read }

  const brokerTrades = buildTrades(read.fills)
  if (!brokerTrades.length) {
    return { status: 200, analysis: { read, brokerTrades, results: [] } }
  }

  // Only journal trades that could plausibly match: entered within a day of
  // the export's span, on the chosen account when one is given.
  const first = brokerTrades[0].entryAt.getTime()
  const last = Math.max(...brokerTrades.map(t => t.entryAt.getTime()))
  const journal = await prisma.trade.findMany({
    where: {
      userId,
      ...(accountId != null ? { accountId } : {}),
      entryTimeUtc: { gte: new Date(first - DAY_MS), lte: new Date(last + DAY_MS) },
    },
  })

  const matched = matchTrades(brokerTrades, journal)

  // A broker trade with no journal entry can be added as a new trade. Its
  // position ID is its first entry fill, so the same file imported again
  // finds it by ID instead of adding it twice.
  const missing = matched.filter(r => r.status === 'not_in_journal')
  missing.forEach(r => { r.positionId = r.broker.entryIds[0] ?? `tradovate:${r.broker.symbol}:${r.broker.entryAt.toISOString()}` })
  const taken = missing.length
    ? await prisma.trade.findMany({
      where: { userId, brokerPositionId: { in: missing.map(r => r.positionId) } },
      select: { brokerPositionId: true, accountId: true },
    })
    : []
  const takenIds = new Set(taken.map(t => t.brokerPositionId))
  missing.forEach(r => { if (takenIds.has(r.positionId)) r.status = 'in_journal_elsewhere' })
  await checkAgainstPlans(userId, accountId, matched.filter(r => r.status === 'not_in_journal'), [body.localTimezone, timezone])

  const results = matched.map(r => {
    if (r.status === 'not_in_journal') {
      const problems = r.broker.pnl == null ? ['The export has no P&L for this trade and its instrument has no known point value.'] : []
      return { ...r, problems }
    }
    if (r.status !== 'will_close') return { ...r, problems: [] }
    const input = { exitTimeUtc: r.broker.exitAt, exitPrice: r.broker.exitPrice, pnl: r.broker.pnl }
    // The same rules a hand-typed close is held to.
    const problems = validateStageB(input, r.trade).map(e => e.message)
    if (r.broker.pnl == null) problems.push('The export has no P&L for this trade and its instrument has no known point value.')
    return { ...r, input, problems }
  })
  return { status: 200, analysis: { read, brokerTrades, results } }
}

// What adding each missing trade would mean under the session rules, worked
// out in time order so that the third trade of a day sees the first two. An
// added trade is a record of something already done, so it is never refused —
// but a broken rule is stored on it, exactly as a hand-logged rule break is.
// The day is read in the trader's own zone, as plans are: the profile's, then
// the browser's, then the platform's.
async function checkAgainstPlans(userId, accountId, rows, fallbackZones) {
  if (!rows.length) return
  const profile = await prisma.profile.findUnique({ where: { userId }, select: { timezone: true } })
  const zone = resolveTimezone(profile?.timezone, ...fallbackZones)
  const key = accountKeyOf(accountId)
  rows.forEach(r => { r.sessionDate = localDate(r.broker.entryAt, zone) })
  const dates = [...new Set(rows.map(r => r.sessionDate))]
  const [plans, first] = await Promise.all([
    prisma.tradingSession.findMany({ where: { userId, sessionDate: { in: dates } }, include: { accountTrades: true } }),
    prisma.tradingSession.findFirst({ where: { userId }, orderBy: { sessionDate: 'asc' }, select: { sessionDate: true } }),
  ])
  const counts = new Map()
  for (const r of [...rows].sort((a, b) => a.broker.entryAt - b.broker.entryAt)) {
    const ofDay = plans.filter(p => p.sessionDate === r.sessionDate)
    const session = governingPlan(ofDay, key)
    const used = session ? (counts.get(session.id) ?? tradesUnder(session, key)) : 0
    r.session = session
    r.violations = evaluateTrade({
      gateActive: Boolean(first && first.sessionDate <= r.sessionDate),
      session,
      accountTrades: used,
      entryTimeUtc: r.broker.entryAt,
      blockedElsewhere: ofDay.some(p => p.status === 'blocked'),
    })
    if (session) counts.set(session.id, used + 1)
  }
}

// A stable name for a broker trade between preview and apply.
const keyOf = (broker) => broker.entryIds.length ? broker.entryIds.join('+') : `${broker.symbol}@${broker.entryAt.toISOString()}`

function present({ read, brokerTrades, results }) {
  const count = (s) => results.filter(r => r.status === s).length
  return {
    shape: read.shape,
    skippedRows: read.skipped,
    summary: {
      brokerTrades: brokerTrades.length,
      willClose: results.filter(r => r.status === 'will_close' && !r.problems.length).length,
      withProblems: results.filter(r => r.status === 'will_close' && r.problems.length).length,
      alreadyClosed: count('already_closed'),
      ambiguous: count('ambiguous'),
      notInJournal: count('not_in_journal'),
      canAdd: results.filter(r => r.status === 'not_in_journal' && !r.problems.length).length,
      inJournalElsewhere: count('in_journal_elsewhere'),
    },
    rows: results.map(r => ({
      status: r.status,
      key: keyOf(r.broker),
      by: r.by ?? null,
      problems: r.problems,
      violations: r.status === 'not_in_journal' ? describeViolations(r.violations ?? []) : [],
      candidates: r.candidates,
      broker: r.broker,
      trade: r.trade && {
        id: r.trade.id, pair: r.trade.pair, direction: r.trade.direction, lotSize: r.trade.lotSize,
        entryTimeUtc: r.trade.entryTimeUtc, entryPrice: r.trade.entryPrice, accountId: r.trade.accountId,
      },
    })),
  }
}

// POST /api/imports/tradovate/preview — what an import would do. Writes nothing.
router.post('/tradovate/preview', handle(async (req, res) => {
  const result = await analyse(req.userId, req.body)
  if (!result.analysis) return res.status(result.status).json(result.body)
  res.json(present(result.analysis))
}))

// POST /api/imports/tradovate/apply — close the confirmed trades, and add the
// confirmed missing ones. Only open, matched, problem-free trades named in
// tradeIds are closed; only problem-free missing trades named in addKeys are
// added. All in one transaction.
router.post('/tradovate/apply', handle(async (req, res) => {
  const result = await analyse(req.userId, req.body)
  if (!result.analysis) return res.status(result.status).json(result.body)

  const wanted = new Set((Array.isArray(req.body.tradeIds) ? req.body.tradeIds : []).map(Number))
  const toClose = result.analysis.results.filter(r => r.status === 'will_close' && !r.problems.length && wanted.has(r.trade.id))
  const addKeys = new Set((Array.isArray(req.body.addKeys) ? req.body.addKeys : []).map(String))
  const toAdd = result.analysis.results
    .filter(r => r.status === 'not_in_journal' && !r.problems.length && addKeys.has(keyOf(r.broker)))
    .sort((a, b) => a.broker.entryAt - b.broker.entryAt)
  const accountId = parseAccountId(req.body.accountId)
  const profile = await prisma.profile.findUnique({ where: { userId: req.userId }, select: { timezone: true } })
  const captureTimezone = resolveTimezone(profile?.timezone, req.body.localTimezone, req.body.timezone)
  const now = new Date()

  const { closed, added } = await prisma.$transaction(async (tx) => {
    const added = []
    for (const r of toAdd) {
      const b = r.broker
      // Counted under the day's plan like any trade taken; the rules it broke,
      // worked out above in time order, go on it permanently.
      if (r.session) await countTrade(tx, { session: r.session, accountKey: accountKeyOf(accountId), withinRules: false })
      const draft = {
        userId: req.userId,
        accountId,
        schemaVersion: 2,
        importSource: 'tradovate_csv',
        brokerPositionId: r.positionId,
        brokerPlatform: 'other',
        pair: b.symbol,
        direction: b.direction,
        lotSize: b.qty,
        entryPrice: b.entryPrice,
        exitPrice: b.exitPrice,
        entryTimeUtc: b.entryAt,
        exitTimeUtc: b.exitAt,
        captureTimezone,
        pnl: b.pnl,
        entryStage: 'complete',
        journaledAt: now,
        sessionId: r.session?.id ?? null,
        ruleViolations: r.violations ?? [],
      }
      const trade = await tx.trade.create({ data: { ...draft, dataQualityFlags: computeDataQualityFlags(draft) } })
      added.push(trade.id)
    }
    const ids = []
    for (const r of toClose) {
      const merged = { ...r.trade, ...r.input, entryStage: 'complete' }
      // Conditional on still being open, so a close typed in another tab
      // meanwhile is not overwritten.
      const { count } = await tx.trade.updateMany({
        where: { id: r.trade.id, userId: req.userId, entryStage: 'pending_exit' },
        data: {
          exitTimeUtc: r.input.exitTimeUtc,
          exitPrice: r.input.exitPrice,
          pnl: r.input.pnl,
          entryStage: 'complete',
          lastEditedAt: now,
          dataQualityFlags: computeDataQualityFlags(merged),
        },
      })
      if (count) ids.push(r.trade.id)
    }
    return { closed: ids, added }
  })

  // Re-read after closing: the response shows the file against the journal
  // as it is now, so the trades just closed come back as already closed
  // rather than still offered for closing.
  const after = await analyse(req.userId, req.body)
  res.json({ closed, added, ...present(after.analysis) })
}))

export default router
