import type { Ticket, Expense, Service, DailyRecord, RetardoBarbero, BarberId } from '../types'

const SERVICES: Record<string, Service> = {
  corte: { id: 'corte', name: 'Corte', price: 180 },
  barba: { id: 'barba', name: 'Barba', price: 80 },
  rasurado: { id: 'rasurado', name: 'Rasurado', price: 30 },
  bigote: { id: 'bigote', name: 'Bigote', price: 50 },
  ceja: { id: 'ceja', name: 'Ceja', price: 40 },
}

const UPDATED_SERVICE_PRICES_START_DATE = '2026-08-10'

const ORIGINAL_SERVICE_PRICES: Record<string, number> = {
  corte: 130,
  barba: 70,
  rasurado: 30,
  bigote: 40,
  ceja: 30,
}

const UPDATED_SERVICE_PRICES: Record<string, number> = {
  corte: 150,
  barba: 80,
  rasurado: 30,
  bigote: 50,
  ceja: 40,
}
const CORTE_PRICE_INCREASE_START_DATE = '2026-12-01'
const SPECIAL_CORTE_PRICE_DATES = new Set(['2026-12-12', '2026-12-19', '2026-12-24', '2026-12-31'])
export const COMMISSION_CHANGE_START_DATE = '2026-12-01'

// El roster cambió el 5 de octubre; los tickets anteriores conservan la nómina histórica.
export const ROSTER_CHANGE_DATE = '2026-10-05'

// Porcentaje de su parte de servicios que conserva cada barbero desde el 1/12/2026.
export const BARBER_KEEP_PERCENT: Record<string, number> = {
  'Sebastián': 60,
  'David': 60,
  'Ángel': 60,
}

export const BARBERS: BarberId[] = Object.keys(BARBER_KEEP_PERCENT) as BarberId[]

// Sólo para conservar los cierres históricos: Sebastián retenía 80% hasta el 30/11/2026.
const HISTORIC_BARBER_KEEP_PERCENT: Record<string, number> = {
  'Sebastián': 80,
}

// José solo permanece en el cálculo histórico anterior al cambio de roster.
const OLD_BARBER_IDS: BarberId[] = ['Sebastián', 'José', 'David']
const OLD_BARBER_RETAINED_PERCENT: Record<string, number> = {
  'Sebastián': 20,
  'José': 40,
  'David': 40,
}

export const OWNERS = [{name: 'UMBRA', percent: 100}]

export interface BarberGanancia {
  barber: string
  grossEarnings: number
  retainedPercent: number
  deductions: number
  lateDeductions: number
  umbraGenerated: number
  netEarnings: number
}

export interface GananciaTodos {
  barbers: BarberGanancia[]
  totalGastos: number
  totalIngresos: number
  gananciaUMBRA: number
  totalBarbersPayout: number
  utilidadDuenos: number
  owners: { name: string; percent: number; amount: number }[]
}

export interface FinancialSummary {
  barbers: Record<string, BarberGanancia>
  serviceRevenue: number
  productRevenue: number
  tips: number
  totalIncome: number
  expenses: number
  lateDeductions: number
  barberPayout: number
  ownerUtility: number
  managerGrossUtility: number
  ticketCount: number
  averageTicket: number
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

export const getBarbersForDate = (date?: string): BarberId[] => (
  date && date < ROSTER_CHANGE_DATE ? [...OLD_BARBER_IDS] : BARBERS
)

export const normalizeBarberSelection = (selection: unknown, date?: string): BarberId[] => {
  const roster = getBarbersForDate(date)
  if (!Array.isArray(selection)) return [...roster]
  const selected = new Set(selection.filter((value): value is BarberId => (
    typeof value === 'string' && roster.includes(value as BarberId)
  )))
  const normalized = roster.filter((barber) => selected.has(barber))
  return normalized.length ? normalized : [...roster]
}

export const getTicketBarbers = (ticket: Ticket, date?: string): BarberId[] => (
  normalizeBarberSelection(ticket.participatingBarbers, date || ticket.date)
)

const getTicketCalculationParticipants = (ticket: Ticket, date: string): string[] => {
  if (date < ROSTER_CHANGE_DATE) {
    const selected = Array.isArray(ticket.participatingBarbers)
      ? ticket.participatingBarbers.filter((barber) => OLD_BARBER_IDS.includes(barber))
      : []
    return selected.length ? selected : [...OLD_BARBER_IDS]
  }
  return getTicketBarbers(ticket, date)
}

const splitCents = (amount: number, participants: string[]): Record<string, number> => {
  const shares: Record<string, number> = Object.fromEntries(participants.map((barber) => [barber, 0]))
  if (!participants.length) return shares
  const cents = Math.round((roundMoney(amount) + Number.EPSILON) * 100)
  const base = Math.floor(cents / participants.length)
  const remainder = cents - base * participants.length
  participants.forEach((barber, index) => {
    shares[barber] = (base + (index < remainder ? 1 : 0)) / 100
  })
  return shares
}

export const getServicePrice = (serviceId: string, date?: string): number => {
  const basePrice = SERVICES[serviceId]?.price || 0

  if (!date) return basePrice
  if (serviceId === 'corte' && SPECIAL_CORTE_PRICE_DATES.has(date)) return 200
  if (serviceId === 'corte' && date >= CORTE_PRICE_INCREASE_START_DATE) return 180

  if (date && date >= UPDATED_SERVICE_PRICES_START_DATE) {
    return UPDATED_SERVICE_PRICES[serviceId] ?? basePrice
  }

  return ORIGINAL_SERVICE_PRICES[serviceId] ?? basePrice
}

export const getBarberKeepPercent = (barber: string, date?: string): number => {
  if (date && date < COMMISSION_CHANGE_START_DATE) {
    return HISTORIC_BARBER_KEEP_PERCENT[barber] ?? BARBER_KEEP_PERCENT[barber] ?? 0
  }
  return BARBER_KEEP_PERCENT[barber] ?? 0
}

export const calculateTicketTotals = (
  items: Ticket['items'],
  products: Ticket['products'],
  tip: number = 0,
  date?: string
) => {
  const serviceSubtotal = roundMoney((Array.isArray(items) ? items : []).reduce((sum, item) => {
    return sum + (getServicePrice(item.serviceId, date) * Number(item.quantity || 0))
  }, 0))

  const productSubtotal = roundMoney((Array.isArray(products) ? products : []).reduce((sum, product) => {
    return sum + Number(product.amount || 0)
  }, 0))

  const normalizedTip = roundMoney(Number(tip || 0))
  const subtotal = roundMoney(serviceSubtotal + productSubtotal)
  const total = roundMoney(subtotal + normalizedTip)

  return {
    serviceSubtotal,
    productSubtotal,
    subtotal,
    total,
    tip: normalizedTip,
  }
}

export const calculateTicketTotal = (ticket: Ticket, date?: string): number => {
  return calculateTicketTotals(
    ticket.items,
    ticket.products,
    ticket.tip,
    date || ticket.date
  ).total
}

export const calculateTicketServiceAndTipTotal = (
  items: Ticket['items'],
  tip: number = 0,
  date?: string
): number => calculateTicketTotals(items, [], tip, date).total

// Reparte servicios y propinas de cada ticket exclusivamente entre sus participantes.
// El roster y el modelo histórico siguen dependiendo de la fecha.
export const calculateDailyEarnings = (
  tickets: Ticket[],
  date?: string,
  retardos: RetardoBarbero[] = []
): Record<string, BarberGanancia> => {
  const ticketDate = date || tickets[0]?.date || ''
  const roster = getBarbersForDate(ticketDate)
  const isLegacyModel = Boolean(ticketDate) && ticketDate < ROSTER_CHANGE_DATE
  const servicesByBarber: Record<string, number> = Object.fromEntries(roster.map((barber) => [barber, 0]))
  const tipsByBarber: Record<string, number> = Object.fromEntries(roster.map((barber) => [barber, 0]))
  const ticketsToCalculate = Array.isArray(tickets) ? tickets : []
  ticketsToCalculate.forEach((ticket) => {
    const totals = calculateTicketTotals(ticket.items || [], ticket.products || [], ticket.tip || 0, date || ticket.date)
    const participants = getTicketCalculationParticipants(ticket, ticketDate)
    const shares = splitCents(totals.serviceSubtotal, participants)
    const ticketTips = ticket.items?.length ? splitCents(totals.tip, participants) : {}
    roster.forEach((barber) => {
      servicesByBarber[barber] += shares[barber] || 0
      tipsByBarber[barber] += ticketTips[barber] || 0
    })
  })
  const lateByBarber: Record<string, number> = {}
  retardos.filter((retardo) => !retardo.voidedAt && (!date || retardo.attendanceDate === date)).forEach((retardo) => {
    lateByBarber[retardo.barberId] = (lateByBarber[retardo.barberId] || 0) + retardo.deductionAmount
  })
  const earnings: Record<string, BarberGanancia> = {}
  const isNewModel = !isLegacyModel
  roster.forEach((barber) => {
    const serviceShare = servicesByBarber[barber] || 0
    const retainedPercent = isNewModel
      ? 100 - getBarberKeepPercent(barber, ticketDate)
      : (OLD_BARBER_RETAINED_PERCENT[barber] ?? 0)
    // El pago del día se redondea a centavos: la semana y el mes son la suma exacta de lo que se pagó cada día.
    const deductions = roundMoney(serviceShare * (retainedPercent / 100))
    const lateDeductions = lateByBarber[barber] || 0
    const tipsShare = tipsByBarber[barber] || 0
    earnings[barber] = {
      barber,
      grossEarnings: roundMoney(serviceShare + tipsShare),
      retainedPercent,
      deductions,
      lateDeductions,
      umbraGenerated: roundMoney(deductions + lateDeductions),
      netEarnings: roundMoney(serviceShare - deductions + tipsShare - lateDeductions),
    }
  })

  return earnings
}

export const calculateNetProfit = (
  tickets: Ticket[], expenses: Expense[], date?: string, retardos: RetardoBarbero[] = []
): number => {
  const dateKey = date || tickets.find((ticket) => ticket.date)?.date || ROSTER_CHANGE_DATE
  return calculateFinancialSummary([{
    date: dateKey,
    record: {date: dateKey, tickets: Array.isArray(tickets) ? tickets : [],
      expenses: Array.isArray(expenses) ? expenses : [], isClosed: false},
  }], retardos).ownerUtility
}

// Consolida periodos completos sin volver a dividir totales que pertenecen a
// días con modelos de reparto distintos. Cada día se reparte con su propia fecha.
export const calculateFinancialSummary = (
  datedRecords: Array<{ date: string; record: DailyRecord }>,
  retardos: RetardoBarbero[] = []
): FinancialSummary => {
  const summary: FinancialSummary = {
    barbers: {},
    serviceRevenue: 0,
    productRevenue: 0,
    tips: 0,
    totalIncome: 0,
    expenses: 0,
    lateDeductions: 0,
    barberPayout: 0,
    ownerUtility: 0,
    managerGrossUtility: 0,
    ticketCount: 0,
    averageTicket: 0,
  }

  const recordByDate = new Map(datedRecords.map(({ date, record }) => [date, record]))
  const activeRetardos = retardos.filter((retardo) => !retardo.voidedAt)
  const dates = new Set([...recordByDate.keys(), ...activeRetardos.map((retardo) => retardo.attendanceDate)])
  dates.forEach((date) => {
    const record = recordByDate.get(date) || {date, tickets: [], expenses: [], isClosed: false}
    const tickets = Array.isArray(record.tickets) ? record.tickets : []
    const expenses = Array.isArray(record.expenses) ? record.expenses : []
    tickets.forEach((ticket) => {
      const totals = calculateTicketTotals(ticket.items, ticket.products, ticket.tip, date)
      summary.serviceRevenue += totals.serviceSubtotal
      summary.productRevenue += totals.productSubtotal
      summary.tips += totals.tip
      summary.totalIncome += totals.total
      summary.ticketCount += 1
    })

    summary.expenses += expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0)

    const dailyRetardos = activeRetardos.filter((retardo) => retardo.attendanceDate === date)
    summary.lateDeductions += dailyRetardos.reduce((sum, retardo) => sum + retardo.deductionAmount, 0)
    const dayEarnings = calculateDailyEarnings(tickets, date, dailyRetardos)
    Object.entries(dayEarnings).forEach(([barber, earnings]) => {
      if (!summary.barbers[barber]) {
        summary.barbers[barber] = {
          barber,
          grossEarnings: 0,
          retainedPercent: earnings.retainedPercent,
          deductions: 0,
          lateDeductions: 0,
          umbraGenerated: 0,
          netEarnings: 0,
        }
      }
      summary.barbers[barber].grossEarnings += earnings.grossEarnings
      summary.barbers[barber].deductions += earnings.deductions
      summary.barbers[barber].lateDeductions += earnings.lateDeductions
      summary.barbers[barber].umbraGenerated += earnings.umbraGenerated
      summary.barbers[barber].netEarnings += earnings.netEarnings
    })
  })

  summary.serviceRevenue = roundMoney(summary.serviceRevenue)
  summary.productRevenue = roundMoney(summary.productRevenue)
  summary.tips = roundMoney(summary.tips)
  summary.totalIncome = roundMoney(summary.totalIncome)
  summary.expenses = roundMoney(summary.expenses)
  summary.lateDeductions = roundMoney(summary.lateDeductions)
  Object.values(summary.barbers).forEach((barber) => {
    barber.grossEarnings = roundMoney(barber.grossEarnings)
    barber.deductions = roundMoney(barber.deductions)
    barber.lateDeductions = roundMoney(barber.lateDeductions)
    barber.umbraGenerated = roundMoney(barber.umbraGenerated)
    barber.netEarnings = roundMoney(barber.netEarnings)
  })

  summary.barberPayout = roundMoney(
    Object.values(summary.barbers).reduce((sum, barber) => sum + barber.netEarnings, 0)
  )
  summary.managerGrossUtility = roundMoney(summary.totalIncome - summary.barberPayout)
  summary.ownerUtility = roundMoney(summary.totalIncome - summary.expenses - summary.barberPayout)
  summary.averageTicket = summary.ticketCount > 0
    ? Math.round(Math.round(summary.totalIncome * 100) / summary.ticketCount) / 100
    : 0

  return summary
}

export const calculateOwnerDistribution = (ownerUtility: number) => {
  const distributable = roundMoney(Math.max(0, ownerUtility))
  let assigned = 0

  return OWNERS.map((owner, index) => {
    const amount = index === OWNERS.length - 1
      ? roundMoney(distributable - assigned)
      : roundMoney(distributable * (owner.percent / 100))
    assigned += amount
    return { ...owner, amount }
  })
}

// Seccion "Ganancia de todos": primero el ingreso bruto retenido por UMBRA y,
// después de gastos, la utilidad distribuible entre los dueños.
export const calculateGananciaTodos = (
  tickets: Ticket[],
  expenses: Expense[],
  date?: string,
  retardos: RetardoBarbero[] = []
): GananciaTodos => {
  const dateKey = date || tickets.find((ticket) => ticket.date)?.date || ROSTER_CHANGE_DATE
  const summary = calculateFinancialSummary([{
    date: dateKey,
    record: {date: dateKey, tickets: Array.isArray(tickets) ? tickets : [],
      expenses: Array.isArray(expenses) ? expenses : [], isClosed: false},
  }], retardos)
  const barbers: BarberGanancia[] = Object.values(summary.barbers)
  const totalIngresos = summary.totalIncome
  const totalGastos = summary.expenses
  const gananciaUMBRA = summary.managerGrossUtility
  const totalBarbersPayout = summary.barberPayout
  const utilidadDuenos = summary.ownerUtility
  const owners = calculateOwnerDistribution(utilidadDuenos)

  return {
    barbers,
    totalGastos,
    totalIngresos,
    gananciaUMBRA,
    totalBarbersPayout,
    utilidadDuenos,
    owners,
  }
}

export const SERVICES_LIST = Object.values(SERVICES)
