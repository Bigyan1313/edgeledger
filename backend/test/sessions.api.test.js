// The session gate end to end: real Postgres, real Express app, real
// transactions. The pure rules are pinned down in session.test.js; this file
// is about the things only the database can get wrong — the counter, the
// locks, the race for the last slot, and whether a refusal really wrote
// nothing.
import { test, before, after, describe as rawDescribe } from 'node:test'
import assert from 'node:assert/strict'

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL
process.env.DATABASE_URL = TEST_DATABASE_URL
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-not-used-anywhere-real'

const describe = TEST_DATABASE_URL ? rawDescribe : rawDescribe.skip
if (!TEST_DATABASE_URL) {
  console.log('TEST_DATABASE_URL is not set — skipping the session gate tests.')
}

// Every trade here is entered "now", and has to land on the same local date
// as the plan written a moment earlier. Run near midnight in a fixed zone and
// that silently stops being true — so pick the fixed-offset zone where it is
// currently around noon. (POSIX Etc zones invert the sign: Etc/GMT+5 is UTC-5.)
function zoneNearNoon() {
  const n = new Date().getUTCHours() - 12
  return n === 0 ? 'Etc/GMT' : n > 0 ? `Etc/GMT+${n}` : `Etc/GMT-${-n}`
}
const ZONE = zoneNearNoon()

// Three users, because readiness is per person: once one is blocked for the
// day, every account they own is — so the blocked-day tests cannot share a
// user with the open-day ones. The third has plans from before one plan
// covered every account. Emails are unique to this file so the suites, which
// node:test runs in parallel, never touch each other's rows.
const EMAILS = { tired: 'session-tired@example.com', rested: 'session-rested@example.com', earlier: 'session-earlier@example.com' }

let server, baseUrl, prisma
const users = {}

before(async () => {
  if (!TEST_DATABASE_URL) return
  const [{ default: app }, { default: client }, { signToken }] = await Promise.all([
    import('../src/app.js'),
    import('../src/prisma/client.js'),
    import('../src/auth/jwt.js'),
  ])
  prisma = client
  await prisma.user.deleteMany({ where: { email: { in: Object.values(EMAILS) } } })

  for (const [key, email] of Object.entries(EMAILS)) {
    const user = await prisma.user.create({ data: { email, passwordHash: 'x' } })
    const accounts = {}
    for (const name of ['Lucid 50K', 'Tradeify 50K', 'Race', 'Blown 25K']) {
      accounts[name] = await prisma.account.create({
        data: { userId: user.id, name, mode: 'Live', status: name === 'Blown 25K' ? 'blown' : 'active' },
      })
    }
    users[key] = { id: user.id, token: signToken(user.id), accounts }
  }

  server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)) })
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
})

after(async () => {
  if (!TEST_DATABASE_URL) return
  await prisma?.user.deleteMany({ where: { email: { in: Object.values(EMAILS) } } })
  await prisma?.$disconnect()
  await new Promise(resolve => server?.close(resolve))
})

function as(who) {
  return async (path, options = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${users[who].token}` },
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
    return { status: res.status, body: res.status === 204 ? null : await res.json() }
  }
}

let positionCounter = 0
const trade = (accountId, overrides = {}) => ({
  accountId,
  brokerPositionId: `SESS-${++positionCounter}-${Date.now()}`,
  brokerAccountId: 'LUC-1',
  brokerPlatform: 'other',
  pair: 'MNQZ6',
  direction: 'long',
  entryTimeUtc: new Date().toISOString(),
  captureTimezone: ZONE,
  entryPrice: 21000,
  stopLoss: 20980,
  takeProfit: 21060,
  lotSize: 1,
  technicalSetup: 'Break & retest',
  emotionalState: 'Calm',
  followedChecklist: true,
  fullPort: false,
  ...overrides,
})

const PLAN = {
  marketSession: 'new_york',
  bias: 'long',
  wantToSee: 'NY sweeps the Asia low, then a 5m BOS back above it',
  noTradeIf: 'Price is still chopping inside the Asia range at 10:30',
  scenarios: [
    { if: 'Asia low swept and reclaimed', then: 'Long the retest, stop under the sweep' },
    { if: 'Asia high taken first with no reaction', then: 'Stand aside, no shorts into strength' },
  ],
  maxTrades: 2,
}

const plan = (overrides = {}) => ({ timezone: ZONE, sleepHours: 7.5, fitToTrade: true, ...PLAN, ...overrides })

const sessionRow = (id) => prisma.tradingSession.findUnique({ where: { id } })
const countFor = async (sessionId, accountKey) =>
  (await prisma.sessionAccountTrades.findUnique({ where: { sessionId_accountKey: { sessionId, accountKey } } }))?.tradesLogged ?? 0
const today = (api, accountId) => api(`/sessions/today?timezone=${ZONE}${accountId === undefined ? '' : `&accountId=${accountId ?? ''}`}`)

describe('before the first plan is ever written', () => {
  const api = as('rested')

  test('trades log exactly as they always did — the rules start when adopted', async () => {
    const { status, body } = await api('/trades', { method: 'POST', body: trade(users.rested.accounts['Lucid 50K'].id) })
    assert.equal(status, 201)
    assert.equal(body.sessionId, null)
    assert.deepEqual(body.ruleViolations, [])
  })

  test('today reports no session and an inactive gate', async () => {
    const { status, body } = await today(api, users.rested.accounts['Lucid 50K'].id)
    assert.equal(status, 200)
    assert.equal(body.session, null)
    assert.equal(body.gate, null)
    assert.equal(body.gateActive, false)
    assert.equal(body.minSleepHours, 6)
  })
})

describe('writing the plan', () => {
  const api = as('rested')

  test('a third trade cannot be planned for — the refusal names the rule', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: plan({ maxTrades: 3 }) })
    assert.equal(status, 400)
    assert.equal(body.fieldErrors[0].field, 'maxTrades')
    assert.match(body.error, /does not go higher/)
  })

  test('an open day needs if/then scenarios', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: plan({ scenarios: [] }) })
    assert.equal(status, 400)
    assert.equal(body.fieldErrors[0].field, 'scenarios')
  })

  test('a plan for a day already gone is refused', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: plan({ sessionDate: '2020-01-01' }) })
    assert.equal(status, 400)
    assert.equal(body.fieldErrors[0].field, 'sessionDate')
  })

  test('one plan covers every active account, each with its own two trades', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: plan() })
    assert.equal(status, 201)
    assert.equal(body.status, 'open')
    assert.equal(body.allAccounts, true)
    assert.equal(body.account, null)
    assert.equal(body.minSleepHoursApplied, 6)
    assert.equal(body.scenarios.length, 2)
    assert.deepEqual(body.accounts.map(a => [a.name, a.tradesRemaining]), [['Lucid 50K', 2], ['Tradeify 50K', 2], ['Race', 2]])
  })

  test('a hidden account is not on the day', async () => {
    const { body } = await today(api)
    assert.ok(!body.session.accounts.some(a => a.name === 'Blown 25K'))
  })

  test('the plan carries its session label', async () => {
    const { body } = await today(api)
    assert.equal(body.session.marketSession, 'new_york')
  })

  test('the plan is locked once written — a second one for the day is refused', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: plan({ maxTrades: 1 }) })
    assert.equal(status, 409)
    assert.match(body.error, /locked once written/)
  })

  test('the database holds one all-accounts plan per day, whatever the route does', async () => {
    const existing = await prisma.tradingSession.findFirst({ where: { userId: users.rested.id, allAccounts: true } })
    const { id: _id, createdAt: _c, openedAt: _o, ...copy } = existing
    await assert.rejects(prisma.tradingSession.create({ data: { ...copy, scenarios: copy.scenarios } }), /Unique constraint/)
  })
})

describe('the trade gate', () => {
  const api = as('rested')
  const lucid = () => users.rested.accounts['Lucid 50K'].id
  const tradeify = () => users.rested.accounts['Tradeify 50K'].id
  let sessionId, firstTradeId

  test('trades 1 and 2 log under the plan', async () => {
    const one = await api('/trades', { method: 'POST', body: trade(lucid()) })
    const two = await api('/trades', { method: 'POST', body: trade(lucid()) })
    assert.equal(one.status, 201)
    assert.equal(two.status, 201)
    assert.ok(one.body.sessionId)
    assert.deepEqual(two.body.ruleViolations, [])
    firstTradeId = one.body.id
    sessionId = one.body.sessionId
    assert.equal(await countFor(sessionId, lucid()), 2)
  })

  test('trade 3 on the same account is refused, carries the plan, and writes nothing', async () => {
    const before = await prisma.trade.count({ where: { userId: users.rested.id } })
    const { status, body } = await api('/trades', { method: 'POST', body: trade(lucid()) })
    assert.equal(status, 409)
    assert.equal(body.code, 'SESSION_RULES')
    assert.deepEqual(body.violations.map(v => v.code), ['over_trade_cap'])
    assert.match(body.session.noTradeIf, /chopping inside the Asia range/)
    assert.equal(body.session.tradesLogged, 2, 'the refusal counts this account, not the day')
    assert.match(body.error, /log it as a rule break/)
    assert.equal(await prisma.trade.count({ where: { userId: users.rested.id } }), before)
    assert.equal(await countFor(sessionId, lucid()), 2)
  })

  test('another account still has its own two', async () => {
    const gate = (await today(api, tradeify())).body.gate
    assert.equal(gate.id, sessionId)
    assert.equal(gate.tradesRemaining, 2)
    const { status, body } = await api('/trades', { method: 'POST', body: trade(tradeify()) })
    assert.equal(status, 201)
    assert.equal(body.sessionId, sessionId)
    assert.deepEqual(body.ruleViolations, [])
  })

  test("today's plan shows each account's count", async () => {
    const { body } = await today(api, lucid())
    const by = Object.fromEntries(body.session.accounts.map(a => [a.name, [a.tradesLogged, a.tradesRemaining]]))
    assert.deepEqual(by['Lucid 50K'], [2, 0])
    assert.deepEqual(by['Tradeify 50K'], [1, 1])
    assert.equal(body.gate.tradesRemaining, 0)
    assert.equal(body.gate.canTrade, false)
    assert.equal((await sessionRow(sessionId)).tradesLogged, 3, 'the plan keeps the day total')
  })

  test('a trade needs an account', async () => {
    const { status, body } = await api('/trades', { method: 'POST', body: trade(null) })
    assert.equal(status, 400)
    assert.ok(body.fieldErrors.some(e => e.field === 'accountId'))
  })

  test('a trade logged with its exit is never refused — what it broke is recorded on it', async () => {
    const { status, body } = await api('/trades', { method: 'POST', body: trade(lucid(), { exitPrice: 21010, exitTimeUtc: new Date().toISOString() }) })
    assert.equal(status, 201)
    assert.deepEqual(body.ruleViolations, ['over_trade_cap'])
    assert.equal(body.loggedAfterClose, true)
    assert.equal(await countFor(sessionId, lucid()), 3)
  })

  test('a trade already taken can be logged — but only as a recorded rule break', async () => {
    const { status, body } = await api('/trades', { method: 'POST', body: trade(lucid(), { acknowledgeRuleBreak: true }) })
    assert.equal(status, 201)
    assert.deepEqual(body.ruleViolations, ['over_trade_cap'])
    assert.equal(body.sessionId, sessionId)
    assert.equal(await countFor(sessionId, lucid()), 4)
  })

  test('only a literal true acknowledges — a truthy string does not', async () => {
    const { status } = await api('/trades', { method: 'POST', body: trade(lucid(), { acknowledgeRuleBreak: 'yes' }) })
    assert.equal(status, 409)
  })

  test('deleting a trade does not hand back a slot', async () => {
    const del = await api(`/trades/${firstTradeId}`, { method: 'DELETE' })
    assert.ok(del.status === 204 || del.status === 200)
    const { status, body } = await api('/trades', { method: 'POST', body: trade(lucid()) })
    assert.equal(status, 409)
    assert.deepEqual(body.violations.map(v => v.code), ['over_trade_cap'])
  })

  test('the violations are not writable through edit or amend', async () => {
    const created = await api('/trades', { method: 'POST', body: trade(lucid(), { acknowledgeRuleBreak: true }) })
    const id = created.body.id
    await api(`/trades/${id}`, { method: 'PUT', body: { ruleViolations: [], sessionId: null } })
    await api(`/trades/${id}/amend`, { method: 'POST', body: { ruleViolations: [], reason: 'clean it up' } })
    const row = await prisma.trade.findUnique({ where: { id } })
    assert.deepEqual(row.ruleViolations, ['over_trade_cap'])
    assert.equal(row.sessionId, sessionId)
  })

  test('a counted trade cannot be moved onto another account', async () => {
    const counted = await prisma.trade.findFirst({ where: { sessionId, accountId: lucid() } })
    const { status, body } = await api(`/trades/${counted.id}`, { method: 'PUT', body: { accountId: tradeify() } })
    assert.equal(status, 409)
    assert.deepEqual(body.lockedFields, ['accountId'])
    assert.equal((await prisma.trade.findUnique({ where: { id: counted.id } })).accountId, lucid())
  })

  test('a trade entered before the plan was written is caught', async () => {
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString()
    const { status, body } = await api('/trades', { method: 'POST', body: trade(tradeify(), { entryTimeUtc: thirtyMinutesAgo }) })
    assert.equal(status, 409)
    assert.deepEqual(body.violations.map(v => v.code), ['before_plan'])
  })

  test('two saves racing for the last slot: exactly one wins', async () => {
    const race = users.rested.accounts.Race.id
    assert.equal((await api('/trades', { method: 'POST', body: trade(race) })).status, 201)
    const results = await Promise.all([
      api('/trades', { method: 'POST', body: trade(race) }),
      api('/trades', { method: 'POST', body: trade(race) }),
      api('/trades', { method: 'POST', body: trade(race) }),
    ])
    const statuses = results.map(r => r.status).sort()
    assert.deepEqual(statuses, [201, 409, 409])
    assert.equal(await countFor(sessionId, race), 2)
    assert.equal(await prisma.trade.count({ where: { sessionId, accountId: race } }), 2)
  })

  test('a hidden account that traded shows up on the day after all', async () => {
    const blown = users.rested.accounts['Blown 25K'].id
    assert.equal((await api('/trades', { method: 'POST', body: trade(blown) })).status, 201)
    const { body } = await today(api)
    assert.equal(body.session.accounts.find(a => a.name === 'Blown 25K')?.tradesLogged, 1)
  })
})

describe('pre-market charts on the plan', () => {
  const api = as('rested')
  const IMG = 'data:image/jpeg;base64,AAAA'
  let sessionId

  test('a plan written without charts has none, and is still open for adding', async () => {
    const { session } = (await today(api)).body
    sessionId = session.id
    assert.deepEqual(session.screenshots, [])
    assert.equal(session.status, 'open')
  })

  test('more can be added while the day is open, up to three', async () => {
    const one = await api(`/sessions/${sessionId}/screenshots`, { method: 'POST', body: { screenshots: [IMG, IMG] } })
    assert.equal(one.status, 200)
    assert.equal(one.body.screenshots.length, 2)
    assert.equal(one.body.accounts.length, 4, 'the reply still carries each account')
    const over = await api(`/sessions/${sessionId}/screenshots`, { method: 'POST', body: { screenshots: [IMG, IMG] } })
    assert.equal(over.status, 400)
    assert.match(over.body.error, /at most 3 charts; this one has 2/)
    assert.equal((await sessionRow(sessionId)).screenshots.length, 2)
  })

  test('a link is not a chart', async () => {
    const bad = await api(`/sessions/${sessionId}/screenshots`, { method: 'POST', body: { screenshots: ['https://x.com/a.png'] } })
    assert.equal(bad.status, 400)
  })

  test('the history list carries a count, not the images, and only the accounts that traded', async () => {
    const row = (await api('/sessions')).body.find(s => s.id === sessionId)
    assert.equal(row.screenshots, undefined)
    assert.equal(row.screenshotCount, 2)
    assert.deepEqual(row.accounts.map(a => a.name).sort(), ['Blown 25K', 'Lucid 50K', 'Race', 'Tradeify 50K'])
  })

  test("another user's plan cannot be given charts", async () => {
    const { status } = await as('tired')(`/sessions/${sessionId}/screenshots`, { method: 'POST', body: { screenshots: [IMG] } })
    assert.equal(status, 404)
  })
})

describe('closing the day', () => {
  const api = as('rested')
  const tradeify = () => users.rested.accounts['Tradeify 50K'].id
  let sessionId

  test('the review needs an honest yes or no', async () => {
    sessionId = (await today(api)).body.session.id
    const { status, body } = await api(`/sessions/${sessionId}/close`, { method: 'POST', body: { review: 'fine' } })
    assert.equal(status, 400)
    assert.equal(body.fieldErrors[0].field, 'followedPlan')
  })

  test('closing records the review and ends the day on every account', async () => {
    const { status, body } = await api(`/sessions/${sessionId}/close`, {
      method: 'POST', body: { followedPlan: true, review: 'Waited for the sweep. No trade. Good day.' },
    })
    assert.equal(status, 200)
    assert.equal(body.status, 'closed')
    assert.equal(body.followedPlan, true)
    assert.ok(body.closedAt)
    assert.ok(body.accounts.every(a => a.canTrade === false))
  })

  test('a closed day takes no more charts', async () => {
    const { status } = await api(`/sessions/${sessionId}/screenshots`, { method: 'POST', body: { screenshots: ['data:image/jpeg;base64,AAAA'] } })
    assert.equal(status, 409)
  })

  test('nothing is taken after the close, and it cannot be closed twice', async () => {
    const after = await api('/trades', { method: 'POST', body: trade(tradeify()) })
    assert.equal(after.status, 409)
    assert.deepEqual(after.body.violations.map(v => v.code), ['after_session_closed'])
    const again = await api(`/sessions/${sessionId}/close`, { method: 'POST', body: { followedPlan: false } })
    assert.equal(again.status, 409)
  })

  test("another user's session is not theirs to close", async () => {
    const { status } = await as('tired')(`/sessions/${sessionId}/close`, { method: 'POST', body: { followedPlan: false } })
    assert.equal(status, 404)
  })
})

describe('a tired day', () => {
  const api = as('tired')
  const lucid = () => users.tired.accounts['Lucid 50K'].id

  test('the trader can set their own floor, within limits', async () => {
    assert.equal((await api('/profile', { method: 'PUT', body: { minSleepHours: 2 } })).status, 400)
    assert.equal((await api('/profile', { method: 'PUT', body: { minSleepHours: 7 } })).status, 200)
    assert.equal((await today(api)).body.minSleepHours, 7)
  })

  test('readiness must be answered even to be told no', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: { timezone: ZONE, sleepHours: 5 } })
    assert.equal(status, 400)
    assert.equal(body.fieldErrors[0].field, 'fitToTrade')
  })

  test('under the floor, the day is blocked — and no plan was asked for', async () => {
    const { status, body } = await api('/sessions', { method: 'POST', body: { timezone: ZONE, sleepHours: 6.5, fitToTrade: true } })
    assert.equal(status, 201)
    assert.equal(body.status, 'blocked')
    assert.equal(body.minSleepHoursApplied, 7)
    assert.match(body.blockedReasons[0], /Slept 6.5h — the floor is 7h/)
    assert.equal(body.wantToSee, null)
    assert.equal(body.maxTrades, null)
    assert.ok(body.accounts.every(a => a.canTrade === false))
  })

  test('the no is final — asking again the same day does not help', async () => {
    const { status } = await api('/sessions', { method: 'POST', body: plan({ sleepHours: 9 }) })
    assert.equal(status, 409)
  })

  test('a blocked day refuses trades on every account', async () => {
    for (const id of [lucid(), users.tired.accounts.Race.id]) {
      const { status, body } = await api('/trades', { method: 'POST', body: trade(id) })
      assert.equal(status, 409)
      assert.deepEqual(body.violations.map(v => v.code), ['trading_while_blocked'])
      assert.ok(body.session.blockedReasons.length)
    }
  })

  test('a blocked day cannot be closed into looking like a traded one', async () => {
    const id = (await today(api)).body.session.id
    const { status } = await api(`/sessions/${id}/close`, { method: 'POST', body: { followedPlan: true } })
    assert.equal(status, 409)
  })

  test('the history lists the one day', async () => {
    const { status, body } = await api('/sessions')
    assert.equal(status, 200)
    assert.equal(body.length, 1)
    assert.equal(body[0].status, 'blocked')
    assert.equal(body[0].allAccounts, true)
  })
})

// Plans written per account before one plan covered them all keep governing
// their own account on their own day — the day the change arrives, a plan
// already written this morning still holds.
describe('a per-account plan written before the change', () => {
  const api = as('earlier')
  const lucid = () => users.earlier.accounts['Lucid 50K'].id
  const tradeify = () => users.earlier.accounts['Tradeify 50K'].id
  let earlierId

  test('still governs its account, with its own limit', async () => {
    const { body: t } = await today(api)
    const row = await prisma.tradingSession.create({
      data: {
        userId: users.earlier.id, accountId: lucid(), sessionDate: t.today, timezone: ZONE,
        sleepHours: 8, fitToTrade: true, minSleepHoursApplied: 6, status: 'open',
        marketSession: 'london', wantToSee: PLAN.wantToSee, noTradeIf: PLAN.noTradeIf, scenarios: PLAN.scenarios, maxTrades: 1,
        openedAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    })
    earlierId = row.id
    assert.equal((await api('/trades', { method: 'POST', body: trade(lucid()) })).status, 201)
    const second = await api('/trades', { method: 'POST', body: trade(lucid()) })
    assert.equal(second.status, 409)
    assert.deepEqual(second.body.violations.map(v => v.code), ['over_trade_cap'])
  })

  test('the other accounts have no plan yet — a warning, saved and tagged — and the day plan can still be written', async () => {
    const before = await api('/trades', { method: 'POST', body: trade(tradeify()) })
    assert.equal(before.status, 201)
    assert.deepEqual(before.body.ruleViolations, ['no_session_plan'])
    assert.equal(before.body.sessionId, null)
    const written = await api('/sessions', { method: 'POST', body: plan() })
    assert.equal(written.status, 201)
    const after = await api('/trades', { method: 'POST', body: trade(tradeify()) })
    assert.equal(after.status, 201)
    assert.equal(after.body.sessionId, written.body.id)
  })

  test('the account keeps its earlier plan, and today lists it', async () => {
    const { body } = await today(api, lucid())
    assert.equal(body.gate.id, earlierId)
    assert.equal(body.gate.tradesRemaining, 0)
    assert.deepEqual(body.earlierPlans.map(p => p.id), [earlierId])
  })

  test('a no-trade answer on an earlier plan blocks the day plan too', async () => {
    const { body: t } = await today(api)
    const user = await prisma.user.create({ data: { email: 'session-earlier-blocked@example.com', passwordHash: 'x' } })
    try {
      const acct = await prisma.account.create({ data: { userId: user.id, name: 'Lucid 50K', mode: 'Live' } })
      await prisma.tradingSession.create({
        data: { userId: user.id, accountId: acct.id, sessionDate: t.today, timezone: ZONE, sleepHours: 4, fitToTrade: true, minSleepHoursApplied: 6, status: 'blocked', blockedReasons: ['Slept 4h — the floor is 6h.'] },
      })
      const { signToken } = await import('../src/auth/jwt.js')
      const res = await fetch(`${baseUrl}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signToken(user.id)}` },
        body: JSON.stringify(plan({ sleepHours: 9 })),
      })
      const body = await res.json()
      assert.equal(res.status, 201)
      assert.equal(body.status, 'blocked')
      assert.match(body.blockedReasons.join(' '), /Lucid 50K/)
    } finally {
      await prisma.user.delete({ where: { id: user.id } })
    }
  })
})
