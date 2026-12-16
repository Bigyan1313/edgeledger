import prisma from '../prisma/client.js'
import { localDate, resolveTimezone, evaluateTrade, describeViolations, serializeGate } from '../domain/session.js'

// Trades with no account are counted under the plan as account 0.
export const accountKeyOf = (accountId) => (accountId == null ? 0 : Number(accountId))

// The plan that governs an account on a day: its own per-account plan if one
// was written before plans covered every account, otherwise the day's one
// all-accounts plan.
export function governingPlan(plans, accountKey) {
  return plans.find(p => !p.allAccounts && accountKeyOf(p.accountId) === accountKey)
    ?? plans.find(p => p.allAccounts)
    ?? null
}

// How many trades an account has logged under a plan.
export const tradesUnder = (plan, accountKey) =>
  plan?.accountTrades?.find(r => r.accountKey === accountKey)?.tradesLogged ?? 0

// Finds the plan a new trade belongs to and works out which rules logging it
// would break. The rules themselves live in evaluateTrade; this only gathers
// what they need from the database.
//
// The trade's day is read in the zone it was captured in, falling back to the
// profile's — the same clock the trader was looking at when they took it.
export async function sessionGateFor({ userId, accountId, entryTimeUtc, captureTimezone }) {
  const profile = await prisma.profile.findUnique({ where: { userId }, select: { timezone: true } })
  const timezone = resolveTimezone(captureTimezone, profile?.timezone)
  const sessionDate = localDate(new Date(entryTimeUtc), timezone)

  const [plans, anyEarlier] = await Promise.all([
    prisma.tradingSession.findMany({ where: { userId, sessionDate }, include: { accountTrades: true } }),
    prisma.tradingSession.findFirst({ where: { userId, sessionDate: { lte: sessionDate } }, select: { id: true } }),
  ])

  const accountKey = accountKeyOf(accountId)
  const session = governingPlan(plans, accountKey)
  const accountTrades = tradesUnder(session, accountKey)
  const violations = evaluateTrade({
    gateActive: Boolean(anyEarlier),
    session,
    accountTrades,
    entryTimeUtc,
    blockedElsewhere: plans.some(p => p.status === 'blocked'),
  })
  return { session, sessionDate, accountKey, accountTrades, violations }
}

// Counts a trade under its plan, inside the transaction that creates it.
// Within the rules, the count is taken only while a slot is free — checked
// and incremented in one statement, so two saves at once cannot both take
// the last one. A trade logged as a rule break is counted regardless: it was
// taken, and the count is of trades taken.
export async function countTrade(tx, { session, accountKey, withinRules }) {
  if (withinRules) {
    const rows = await tx.$queryRaw`
      INSERT INTO "SessionAccountTrades" ("sessionId", "accountKey", "tradesLogged")
      VALUES (${session.id}, ${accountKey}, 1)
      ON CONFLICT ("sessionId", "accountKey") DO UPDATE
        SET "tradesLogged" = "SessionAccountTrades"."tradesLogged" + 1
        WHERE "SessionAccountTrades"."tradesLogged" < ${session.maxTrades}
      RETURNING "tradesLogged"`
    if (!rows.length) throw new TradeCapRace('over_trade_cap')
    const { count } = await tx.tradingSession.updateMany({
      where: { id: session.id, status: 'open' },
      data: { tradesLogged: { increment: 1 } },
    })
    if (count === 0) throw new TradeCapRace('after_session_closed')
    return
  }
  await tx.$executeRaw`
    INSERT INTO "SessionAccountTrades" ("sessionId", "accountKey", "tradesLogged")
    VALUES (${session.id}, ${accountKey}, 1)
    ON CONFLICT ("sessionId", "accountKey") DO UPDATE
      SET "tradesLogged" = "SessionAccountTrades"."tradesLogged" + 1`
  await tx.tradingSession.update({ where: { id: session.id }, data: { tradesLogged: { increment: 1 } } })
}

// The refusal. It says what was broken, and carries the plan the trader wrote
// while calm — the no-trade condition in their own words is the most useful
// thing to put in front of them at this moment.
export function sessionRulesResponse(res, { session, accountTrades = 0, violations }) {
  const described = describeViolations(violations)
  return res.status(409).json({
    error: `Not logged: ${described.map(v => v.message).join(' ')} If you already took this trade, log it as a rule break — it will be recorded as one.`,
    code: 'SESSION_RULES',
    violations: described,
    session: serializeGate(session, accountTrades),
  })
}

// Thrown inside the create transaction when the rules changed between the
// check and the write — the last slot taken from another tab, or the day
// closed meanwhile. `violation` is the rule the trade would now break.
export class TradeCapRace extends Error {
  constructor(violation) {
    super(violation)
    this.violation = violation
  }
}
