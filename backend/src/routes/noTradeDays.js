import { Router } from 'express'
import prisma from '../prisma/client.js'
import { tradingDay } from '../domain/tradingDay.js'
import { validatePictures } from '../domain/validation.js'
import { parseId } from './ownership.js'

// Days with no trade, recorded on purpose. One per trading day; a day that
// already has a trade logged on it was not a no-trade day.

const router = Router()
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export const NO_TRADE_OUTCOMES = ['followed_rules', 'missed_trade', 'day_off']
const MAX_NOTES = 2000
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())

function validate(input, { creating }) {
  const errors = []
  if (creating) {
    if (!isDate(input.date)) errors.push({ field: 'date', message: 'Choose the day.' })
    else if (input.date > tradingDay(new Date())) errors.push({ field: 'date', message: 'A no-trade day is recorded on the day or after it — not ahead of time.' })
  }
  if ((creating || input.outcome !== undefined) && !NO_TRADE_OUTCOMES.includes(input.outcome)) {
    errors.push({ field: 'outcome', message: 'How was it — followed the rules, missed a trade, or a day off?' })
  }
  if (input.notes != null && (typeof input.notes !== 'string' || input.notes.length > MAX_NOTES)) errors.push({ field: 'notes', message: `Keep the notes under ${MAX_NOTES} characters.` })
  if (input.screenshots !== undefined) errors.push(...validatePictures(input.screenshots))
  return errors
}

const reject = (res, errors) => res.status(400).json({ error: errors.map(e => e.message).join(' '), fieldErrors: errors })
const clean = (body) => ({
  ...(body.outcome !== undefined ? { outcome: body.outcome } : {}),
  ...(body.notes !== undefined ? { notes: typeof body.notes === 'string' ? body.notes.trim() || null : body.notes } : {}),
  ...(body.screenshots !== undefined ? { screenshots: body.screenshots } : {}),
})

// Trades logged on a trading day: looked for within a day either side, then
// matched exactly by the 5 pm Chicago rollover.
async function tradesOn(userId, date) {
  const from = new Date(`${date}T00:00:00Z`); from.setUTCDate(from.getUTCDate() - 1)
  const to = new Date(`${date}T00:00:00Z`); to.setUTCDate(to.getUTCDate() + 2)
  const near = await prisma.trade.findMany({ where: { userId, entryTimeUtc: { gte: from, lt: to } }, select: { entryTimeUtc: true } })
  return near.filter(t => tradingDay(t.entryTimeUtc) === date).length
}

// GET /api/no-trade-days — newest first, the images left out of the list.
router.get('/', handle(async (req, res) => {
  const rows = await prisma.noTradeDay.findMany({ where: { userId: req.userId }, orderBy: { date: 'desc' } })
  res.json(rows.map(({ screenshots, ...r }) => ({ ...r, screenshotCount: screenshots.length })))
}))

// GET /api/no-trade-days/:date — one day, with its pictures, or null.
router.get('/:date', handle(async (req, res) => {
  if (!isDate(req.params.date)) return res.status(400).json({ error: 'Not a date.' })
  const row = await prisma.noTradeDay.findUnique({ where: { userId_date: { userId: req.userId, date: req.params.date } } })
  res.json({ date: req.params.date, today: tradingDay(new Date()), record: row, tradesLogged: await tradesOn(req.userId, req.params.date) })
}))

router.post('/', handle(async (req, res) => {
  const input = { date: req.body.date, ...clean(req.body) }
  const errors = validate(input, { creating: true })
  if (errors.length) return reject(res, errors)
  const trades = await tradesOn(req.userId, input.date)
  if (trades) return res.status(409).json({ error: `${trades} trade${trades === 1 ? ' is' : 's are'} logged on ${input.date}, so it was not a no-trade day.` })
  try {
    res.status(201).json(await prisma.noTradeDay.create({ data: { userId: req.userId, ...input } }))
  } catch (err) {
    if (err?.code === 'P2002') return res.status(409).json({ error: `${input.date} is already recorded as a no-trade day. Edit it instead.` })
    throw err
  }
}))

router.put('/:id', handle(async (req, res) => {
  const existing = await prisma.noTradeDay.findFirst({ where: { id: parseId(req.params.id) ?? -1, userId: req.userId } })
  if (!existing) return res.status(404).json({ error: 'Not found' })
  const input = clean(req.body)
  const errors = validate(input, { creating: false })
  if (errors.length) return reject(res, errors)
  res.json(await prisma.noTradeDay.update({ where: { id: existing.id }, data: { ...input, updatedAt: new Date() } }))
}))

export default router
