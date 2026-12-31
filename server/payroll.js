import { conservaDe, idsDelDia, nombreBarbero, quienesAtienden } from './equipo.js'

export const ROSTER_CHANGE_DATE = '2026-10-05'
export const COMMISSION_CHANGE_START_DATE = '2026-12-01'
// José es histórico, solo hasta el cambio de roster; las retenciones antiguas se le transferían.
const OLD_BARBER_IDS = ['Sebastián', 'José', 'David']
const OLD_BARBER_RETAINED_PERCENT = { Sebastián: 20, José: 40, David: 40 }
const SERVICE_PRICES_OLD = { corte: 130, barba: 70, rasurado: 30, bigote: 40, ceja: 30 }
const SERVICE_PRICES_NEW = { corte: 150, barba: 80, rasurado: 30, bigote: 50, ceja: 40 }
const SERVICE_PRICES_DECEMBER_2026 = { ...SERVICE_PRICES_NEW, corte: 180 }
const UPDATED_SERVICE_PRICES_START_DATE = '2026-08-10'
const CORTE_PRICE_INCREASE_START_DATE = '2026-12-01'
const SPECIAL_CORTE_PRICE_DATES = new Set(['2026-12-12', '2026-12-19', '2026-12-24', '2026-12-31'])

const roundMoney = (amount) => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100

function validDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function getServicePrice(serviceId, date) {
  if (!date) return SERVICE_PRICES_DECEMBER_2026[serviceId] || 0
  if (serviceId === 'corte' && SPECIAL_CORTE_PRICE_DATES.has(date)) return 200
  const prices = date >= CORTE_PRICE_INCREASE_START_DATE
    ? SERVICE_PRICES_DECEMBER_2026
    : date >= UPDATED_SERVICE_PRICES_START_DATE
      ? SERVICE_PRICES_NEW
      : SERVICE_PRICES_OLD
  return prices[serviceId] || 0
}

export function getBarberKeepPercent(barber, date) {
  return conservaDe(barber, date)
}

export function getBarbersForDate(date) {
  return date < ROSTER_CHANGE_DATE ? [...OLD_BARBER_IDS] : idsDelDia(date)
}

/** Los que entran en un ticket nuevo cuando no se elige a nadie. */
export function getDefaultBarbersForDate(date) {
  return date < ROSTER_CHANGE_DATE ? [...OLD_BARBER_IDS] : quienesAtienden(date)
}

export function normalizeTicketBarbers(ticket, date) {
  const roster = getBarbersForDate(date)
  if (!Array.isArray(ticket?.participatingBarbers)) return getDefaultBarbersForDate(date)
  const selected = new Set(ticket.participatingBarbers.filter((barber) => roster.includes(barber)))
  const normalized = roster.filter((barber) => selected.has(barber))
  return normalized.length ? normalized : getDefaultBarbersForDate(date)
}

function getTicketCalculationParticipants(ticket, date) {
  if (date < ROSTER_CHANGE_DATE) {
    const selected = Array.isArray(ticket?.participatingBarbers)
      ? ticket.participatingBarbers.filter((barber) => OLD_BARBER_IDS.includes(barber))
      : []
    return selected.length ? selected : [...OLD_BARBER_IDS]
  }
  return normalizeTicketBarbers(ticket, date)
}

function splitServiceCents(amount, participants) {
  const shares = Object.fromEntries(participants.map((barber) => [barber, 0]))
  if (!participants.length) return shares
  const cents = Math.round(roundMoney(amount) * 100)
  const shareCents = Math.floor(cents / participants.length)
  const remainder = cents - shareCents * participants.length
  participants.forEach((barber, index) => {
    shares[barber] = (shareCents + (index < remainder ? 1 : 0)) / 100
  })
  return shares
}

export function calculateTicketAmounts(items, products, tip, date) {
  const serviceSubtotal = roundMoney(items.reduce((sum, item) => (
    sum + getServicePrice(item.serviceId, date) * Number(item.quantity || 0)
  ), 0))
  const productSubtotal = roundMoney(products.reduce((sum, product) => sum + Number(product.amount || 0), 0))
  const normalizedTip = roundMoney(Number(tip || 0))
  const subtotal = roundMoney(serviceSubtotal + productSubtotal)
  return {
    serviceSubtotal,
    productSubtotal,
    subtotal,
    tip: normalizedTip,
    total: roundMoney(subtotal + normalizedTip),
  }
}

function calculateDailyFinance(record, date, retardos) {
  const roster = getBarbersForDate(date)
  const servicesByBarber = Object.fromEntries(roster.map((barber) => [barber, 0]))
  const tipsByBarber = Object.fromEntries(roster.map((barber) => [barber, 0]))
  let serviceRevenue = 0
  let productRevenue = 0
  let tips = 0
  let ticketCount = 0

  for (const ticket of Array.isArray(record?.tickets) ? record.tickets : []) {
    const amounts = calculateTicketAmounts(
      Array.isArray(ticket.items) ? ticket.items : [],
      Array.isArray(ticket.products) ? ticket.products : [],
      ticket.tip,
      date,
    )
    serviceRevenue += amounts.serviceSubtotal
    productRevenue += amounts.productSubtotal
    tips += amounts.tip
    ticketCount += 1
    const participants = getTicketCalculationParticipants(ticket, date)
    const shares = splitServiceCents(amounts.serviceSubtotal, participants)
    const ticketTips = Array.isArray(ticket.items) && ticket.items.length
      ? splitServiceCents(amounts.tip, participants)
      : {}
    for (const barber of roster) {
      servicesByBarber[barber] += shares[barber] || 0
      tipsByBarber[barber] += ticketTips[barber] || 0
    }
  }

  // Cada propina se reparte únicamente entre quienes participaron en ese servicio.

  const lateByBarber = {}
  const dayRetardos = retardos.filter((item) => !item.voidedAt && item.attendanceDate === date)
  for (const item of dayRetardos) {
    lateByBarber[item.barberId] = (lateByBarber[item.barberId] || 0) + Number(item.deductionAmount || 0)
  }

  const isNewModel = date >= ROSTER_CHANGE_DATE
  const barbers = {}
  for (const barber of roster) {
    const retainedPercent = isNewModel
      ? 100 - getBarberKeepPercent(barber, date)
      : (OLD_BARBER_RETAINED_PERCENT[barber] || 0)
    const serviceShare = servicesByBarber[barber] || 0
    const deductions = roundMoney(serviceShare * retainedPercent / 100)
    const lateDeductions = lateByBarber[barber] || 0
    const tipsShare = tipsByBarber[barber] || 0
    barbers[barber] = {
      barber,
      grossEarnings: roundMoney(serviceShare + tipsShare),
      retainedPercent,
      deductions,
      lateDeductions,
      umbraGenerated: roundMoney(deductions + lateDeductions),
      netEarnings: roundMoney(serviceShare - deductions + tipsShare - lateDeductions),
    }
  }

  const expenses = (Array.isArray(record?.expenses) ? record.expenses : []).reduce(
    (sum, expense) => sum + Number(expense.amount || 0), 0
  )
  const totalIncome = serviceRevenue + productRevenue + tips
  const barberPayout = Object.values(barbers).reduce((sum, item) => sum + item.netEarnings, 0)
  const lateDeductions = dayRetardos.reduce((sum, item) => sum + Number(item.deductionAmount || 0), 0)

  return {
    barbers,
    serviceRevenue,
    productRevenue,
    tips,
    totalIncome,
    expenses,
    lateDeductions,
    barberPayout,
    ticketCount,
  }
}

function dateRangeForPeriod(date, period) {
  const [year, month, day] = date.split('-').map(Number)
  if (period === 'day') return { from: date, to: date }
  if (period === 'month') {
    return {
      from: `${year}-${String(month).padStart(2, '0')}-01`,
      to: `${year}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`,
    }
  }
  const reference = new Date(Date.UTC(year, month - 1, day))
  const mondayOffset = (reference.getUTCDay() + 6) % 7
  const monday = new Date(reference)
  monday.setUTCDate(reference.getUTCDate() - mondayOffset)
  const sunday = new Date(monday)
  sunday.setUTCDate(monday.getUTCDate() + 6)
  return { from: monday.toISOString().slice(0, 10), to: sunday.toISOString().slice(0, 10) }
}

export function calculateFinancialSummary(records, retardos = [], from, to) {
  const summary = {
    barbers: {}, serviceRevenue: 0, productRevenue: 0, tips: 0,
    totalIncome: 0, expenses: 0, lateDeductions: 0, barberPayout: 0,
    ownerUtility: 0, managerGrossUtility: 0, ticketCount: 0, averageTicket: 0,
  }
  const dates = new Set([
    ...Object.keys(records || {}),
    ...retardos.map((item) => item.attendanceDate),
  ].filter((date) => validDateKey(date) && date >= from && date <= to))

  for (const date of dates) {
    const daily = calculateDailyFinance(records?.[date] || {}, date, retardos)
    summary.serviceRevenue += daily.serviceRevenue
    summary.productRevenue += daily.productRevenue
    summary.tips += daily.tips
    summary.totalIncome += daily.totalIncome
    summary.expenses += daily.expenses
    summary.lateDeductions += daily.lateDeductions
    summary.ticketCount += daily.ticketCount
    for (const [barber, earnings] of Object.entries(daily.barbers)) {
        if (!summary.barbers[barber]) {
          summary.barbers[barber] = {
            barber, grossEarnings: 0, retainedPercent: earnings.retainedPercent,
            deductions: 0, lateDeductions: 0, umbraGenerated: 0, netEarnings: 0,
          }
        }
        for (const key of ['grossEarnings', 'deductions', 'lateDeductions', 'umbraGenerated', 'netEarnings']) {
          summary.barbers[barber][key] += earnings[key]
        }
    }
  }

  summary.serviceRevenue = roundMoney(summary.serviceRevenue)
  summary.productRevenue = roundMoney(summary.productRevenue)
  summary.tips = roundMoney(summary.tips)
  summary.totalIncome = roundMoney(summary.totalIncome)
  summary.expenses = roundMoney(summary.expenses)
  summary.lateDeductions = roundMoney(summary.lateDeductions)
  for (const barber of Object.values(summary.barbers)) {
    for (const key of ['grossEarnings', 'deductions', 'lateDeductions', 'umbraGenerated', 'netEarnings']) {
      barber[key] = roundMoney(barber[key])
    }
  }
  summary.barberPayout = roundMoney(Object.values(summary.barbers).reduce((sum, item) => sum + item.netEarnings, 0))
  summary.managerGrossUtility = roundMoney(summary.totalIncome - summary.barberPayout)
  summary.ownerUtility = roundMoney(summary.totalIncome - summary.expenses - summary.barberPayout)
  summary.averageTicket = summary.ticketCount
    ? Math.round(Math.round(summary.totalIncome * 100) / summary.ticketCount) / 100 : 0
  return summary
}

export function calculateFinancialPeriods(records, retardos, date) {
  return Object.fromEntries(['day', 'week', 'month'].map((period) => {
    const { from, to } = dateRangeForPeriod(date, period)
    return [period, calculateFinancialSummary(records, retardos, from, to)]
  }))
}

export function calculateDailyFinancialBreakdown(records, retardos = [], monthKey) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthKey || ''))) return []

  const from = `${monthKey}-01`
  const [year, month] = monthKey.split('-').map(Number)
  const to = `${monthKey}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`
  return calculateDailyFinancialBreakdownForRange(records, retardos, from, to)
}

export function calculateDailyFinancialBreakdownForRange(records, retardos = [], from, to) {
  if (!validDateKey(from) || !validDateKey(to) || from > to) return []

  const dates = new Set([
    ...Object.keys(records || {}),
    ...retardos.map((item) => item.attendanceDate),
  ].filter((date) => validDateKey(date) && date >= from && date <= to))

  return [...dates].sort().map((date) => {
    const daily = calculateDailyFinance(records?.[date] || {}, date, retardos)
    const barberPayout = Object.values(daily.barbers).reduce((sum, barber) => sum + barber.netEarnings, 0)
    return {
      date,
      umbraIncome: roundMoney(daily.totalIncome - barberPayout),
      expenses: roundMoney(daily.expenses),
    }
  }).filter((row) => row.umbraIncome !== 0 || row.expenses !== 0)
}

export function dailyBarberPayoutsForGerente(daySummary) {
  return Object.fromEntries(Object.entries(daySummary.barbers).map(([name, barber]) => (
    [name, roundMoney(barber.netEarnings)]
  )))
}

export function financialSummaryForGerente(date, daySummary) {
  return {
    date,
    barberEarnings: dailyBarberPayoutsForGerente(daySummary),
  }
}

export function getMexicoClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const value = (type) => parts.find((part) => part.type === type)?.value || ''
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  }
}

export function calculateRetardoForDate(barberId, arrivalTime, attendanceDate, now = new Date()) {
  if (!validDateKey(attendanceDate)) return { ok: false, error: 'La fecha del retardo no es válida.' }
  if (!idsDelDia(attendanceDate).includes(barberId)) return { ok: false, error: 'Selecciona un barbero válido.' }
  const match = String(arrivalTime || '').match(/^([01]\d|2[0-3]):([0-5]\d)$/)
  if (!match) return { ok: false, error: 'Ingresa una hora válida en formato HH:MM.' }

  const arrivalMinutes = Number(match[1]) * 60 + Number(match[2])
  const clock = getMexicoClock(now)
  if (attendanceDate > clock.date) return { ok: false, error: 'La fecha del retardo no puede estar en el futuro.' }
  const currentMinutes = Number(clock.time.slice(0, 2)) * 60 + Number(clock.time.slice(3, 5))
  if (attendanceDate === clock.date && arrivalMinutes > currentMinutes) {
    return { ok: false, error: 'La hora de llegada no puede estar en el futuro.' }
  }

  const lateMinutes = Math.max(0, arrivalMinutes - (9 * 60))
  const deductionAmount = Math.floor(lateMinutes / 10) * 50
  return {
    ok: true,
    barberId,
    barberName: nombreBarbero(barberId),
    attendanceDate,
    arrivalTime: `${match[1]}:${match[2]}`,
    lateMinutes,
    deductionAmount,
    eligible: deductionAmount > 0,
  }
}

export function calculateRetardo(barberId, arrivalTime, now = new Date()) {
  return calculateRetardoForDate(barberId, arrivalTime, getMexicoClock(now).date, now)
}
