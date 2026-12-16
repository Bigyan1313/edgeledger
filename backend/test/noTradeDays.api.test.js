// No Trade Day through the real app and database.
import { test, before, after, describe as rawDescribe } from 'node:test'
import assert from 'node:assert/strict'

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL
process.env.DATABASE_URL = TEST_DATABASE_URL
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-not-used-anywhere-real'
const describe = TEST_DATABASE_URL ? rawDescribe : rawDescribe.skip

const EMAILS = ['ntd-me@example.com', 'ntd-other@example.com']
let server, baseUrl, prisma, tokens = [], userId, tradingDay

before(async () => {
  if (!TEST_DATABASE_URL) return
  const [{ default: app }, { default: client }, { signToken }, td] = await Promise.all([
    import('../src/app.js'), import('../src/prisma/client.js'), import('../src/auth/jwt.js'), import('../src/domain/tradingDay.js'),
  ])
  prisma = client; tradingDay = td.tradingDay
  await prisma.user.deleteMany({ where: { email: { in: EMAILS } } })
  for (const email of EMAILS) {
    const u = await prisma.user.create({ data: { email, passwordHash: 'x' } })
    tokens.push(signToken(u.id)); userId ??= u.id
  }
  server = await new Promise(r => { const s = app.listen(0, () => r(s)) })
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
})
after(async () => {
  if (!TEST_DATABASE_URL) return
  await prisma?.user.deleteMany({ where: { email: { in: EMAILS } } })
  await prisma?.$disconnect()
  await new Promise(r => server?.close(r))
})
const api = (path, { method = 'GET', body, who = 0 } = {}) => fetch(`${baseUrl}${path}`, {
  method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[who]}` }, body: body ? JSON.stringify(body) : undefined,
}).then(async r => ({ status: r.status, body: await r.json() }))

describe('no trade days', () => {
  let id
  test('a day is recorded with how it went, notes and a picture', async () => {
    const { status, body } = await api('/no-trade-days', { method: 'POST', body: { date: '2026-12-10', outcome: 'followed_rules', notes: ' Chop all morning, nothing qualified. ', screenshots: ['data:image/jpeg;base64,AAAA'] } })
    assert.equal(status, 201)
    assert.equal(body.notes, 'Chop all morning, nothing qualified.')
    assert.equal(body.screenshots.length, 1)
    id = body.id
  })
  test('one per day; the second is refused, the first can be edited', async () => {
    assert.equal((await api('/no-trade-days', { method: 'POST', body: { date: '2026-12-10', outcome: 'day_off' } })).status, 409)
    const edit = await api(`/no-trade-days/${id}`, { method: 'PUT', body: { outcome: 'missed_trade' } })
    assert.equal(edit.body.outcome, 'missed_trade')
    assert.ok(edit.body.updatedAt)
  })
  test('how it went is required and must be one of the three; a future day is refused', async () => {
    assert.equal((await api('/no-trade-days', { method: 'POST', body: { date: '2026-12-09' } })).status, 400)
    assert.equal((await api('/no-trade-days', { method: 'POST', body: { date: '2026-12-09', outcome: 'lazy' } })).status, 400)
    assert.equal((await api('/no-trade-days', { method: 'POST', body: { date: '2099-01-01', outcome: 'day_off' } })).status, 400)
  })
  test('a day with a trade logged on it — by the 5 pm Chicago trading day — was not a no-trade day', async () => {
    // 7:30 pm Chicago on the 7th is the 8th's Asia session.
    await prisma.trade.create({ data: { userId, pair: 'MNQ', direction: 'long', entryTimeUtc: new Date('2026-12-08T01:30:00Z'), entryStage: 'pending_exit' } })
    assert.equal(tradingDay('2026-12-08T01:30:00Z'), '2026-12-08')
    const { status, body } = await api('/no-trade-days', { method: 'POST', body: { date: '2026-12-08', outcome: 'day_off' } })
    assert.equal(status, 409)
    assert.match(body.error, /1 trade is logged/)
    assert.equal((await api('/no-trade-days', { method: 'POST', body: { date: '2026-12-07', outcome: 'day_off' } })).status, 201)
  })
  test('the day can be looked up; the list leaves the images out; another user sees none of it', async () => {
    const day = await api('/no-trade-days/2026-12-10')
    assert.equal(day.body.record.outcome, 'missed_trade')
    const list = await api('/no-trade-days')
    assert.equal(list.body[0].screenshots, undefined)
    assert.equal(list.body.find(d => d.date === '2026-12-10').screenshotCount, 1)
    assert.deepEqual((await api('/no-trade-days', { who: 1 })).body, [])
    assert.equal((await api(`/no-trade-days/${id}`, { method: 'PUT', body: { outcome: 'day_off' }, who: 1 })).status, 404)
  })
})
