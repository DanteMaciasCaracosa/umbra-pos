import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BARBER_KEEP_PERCENT,
  calculateDailyEarnings,
  calculateFinancialSummary,
  calculateTicketServiceAndTipTotal,
  calculateTicketTotals,
  getBarberKeepPercent,
  getServicePrice,
  SERVICES_LIST,
} from './calculations.ts'
import type { Ticket } from '../types/index.ts'

const date = '2026-11-06'

test('el precio del corte cambia el 1 de diciembre sin reescribir tickets históricos', () => {
  assert.equal(getServicePrice('corte', '2026-11-30'), 150)
  assert.equal(getServicePrice('corte', '2026-12-01'), 180)
  assert.equal(getServicePrice('corte', '2026-12-12'), 200)
  assert.equal(getServicePrice('corte', '2026-12-19'), 200)
  assert.equal(getServicePrice('corte', '2026-12-24'), 200)
  assert.equal(getServicePrice('corte', '2026-12-31'), 200)
  assert.equal(getServicePrice('corte', '2026-12-13'), 180)
  assert.equal(getServicePrice('corte', '2026-12-26'), 180)
  assert.equal(getServicePrice('corte'), 180)
  assert.equal(SERVICES_LIST.find((service) => service.id === 'corte')?.price, 180)
  assert.equal(getServicePrice('barba', '2026-12-01'), 80)
  assert.equal(getServicePrice('bigote', '2026-12-01'), 50)
  assert.equal(getServicePrice('rasurado', '2026-12-01'), 30)
  assert.equal(getServicePrice('ceja', '2026-12-01'), 40)
  assert.equal(calculateTicketTotals([{ serviceId: 'corte', quantity: 1 }], [], 0, '2026-11-30').total, 150)
  assert.equal(calculateTicketTotals([{ serviceId: 'corte', quantity: 1 }], [], 0, '2026-12-01').total, 180)
  assert.equal(calculateTicketTotals([{ serviceId: 'corte', quantity: 1 }], [], 0, '2026-12-12').total, 200)
})

test('el precio fechado de $200 conserva la nómina 60/40 y no modifica servicios adicionales', () => {
  const date = '2026-12-12'
  const ticket: Ticket = {
    id: 'special-saturday-cut',
    date,
    timestamp: '',
    items: [{serviceId: 'corte', quantity: 1}, {serviceId: 'barba', quantity: 1}],
    products: [],
    tip: 20,
    total: 300,
    subtotal: 280,
    participatingBarbers: ['Sebastián'],
  }
  const summary = calculateFinancialSummary([{
    date,
    record: {date, tickets: [ticket], expenses: [], isClosed: false},
  }])

  assert.equal(getServicePrice('barba', date), 80)
  assert.equal(summary.serviceRevenue, 280)
  assert.equal(summary.totalIncome, 300)
  assert.equal(summary.barbers.Sebastián.netEarnings, 188)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 112)
  assert.equal(summary.barberPayout, 188)
  assert.equal(summary.managerGrossUtility, 112)
})

test('el nuevo reparto es 60/40 para todos y mantiene el 80% histórico de Sebastián hasta noviembre', () => {
  assert.deepEqual(BARBER_KEEP_PERCENT, {'Sebastián': 60, David: 60, 'Ángel': 60})
  for (const barber of Object.keys(BARBER_KEEP_PERCENT)) {
    assert.equal(getBarberKeepPercent(barber, '2026-12-01'), 60)
  }
  assert.equal(getBarberKeepPercent('Sebastián', '2026-11-30'), 80)
  assert.equal(getBarberKeepPercent('Sebastián'), 60)

  const date = '2026-12-01'
  const tickets: Ticket[] = Array.from({length: 5}, (_, index) => ({
    id: `new-seb-cut-${index}`,
    date,
    timestamp: '',
    items: [{serviceId: 'corte', quantity: 1}],
    products: [],
    tip: 0,
    total: 180,
    subtotal: 180,
    participatingBarbers: ['Sebastián'],
  }))
  const summary = calculateFinancialSummary([{
    date,
    record: {date, tickets, expenses: [], isClosed: false},
  }])

  assert.equal(summary.serviceRevenue, 900)
  assert.equal(summary.barbers.Sebastián.netEarnings, 540)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 360)
  assert.equal(summary.barberPayout, 540)
  assert.equal(summary.managerGrossUtility, 360)
})

test('un corte de diciembre separa la propina del reparto 60/40 de servicios', () => {
  const date = '2026-12-01'
  const ticket: Ticket = {
    id: 'december-cut-tip',
    date,
    timestamp: '',
    items: [{serviceId: 'corte', quantity: 1}],
    products: [],
    tip: 30,
    total: 210,
    subtotal: 180,
    participatingBarbers: ['Sebastián'],
  }
  const earnings = calculateDailyEarnings([ticket], date)
  const summary = calculateFinancialSummary([{
    date,
    record: {date, tickets: [ticket], expenses: [], isClosed: false},
  }])

  assert.equal(earnings.Sebastián.netEarnings, 138)
  assert.equal(earnings.Sebastián.umbraGenerated, 72)
  assert.equal(earnings.David.netEarnings, 0)
  assert.equal(earnings['Ángel'].netEarnings, 0)
  assert.equal(summary.serviceRevenue, 180)
  assert.equal(summary.tips, 30)
  assert.equal(summary.barberPayout, 138)
  assert.equal(summary.managerGrossUtility, 72)
})

test('el ticket mixto suma productos al total, pero solo comisiona servicio y paga 100% de propina', () => {
  const date = '2026-12-01'
  const ticket: Ticket = {
    id: 'mixed-december-ticket',
    date,
    timestamp: '',
    items: [{serviceId: 'corte', quantity: 1}],
    products: [{id: 'polvo', name: 'Polvo', amount: 200, quantity: 1, cost: 116.6}],
    tip: 30,
    total: 410,
    subtotal: 380,
    participatingBarbers: ['Sebastián', 'David'],
  }
  const records = [{date, record: {date, tickets: [ticket], expenses: [], isClosed: false}}]
  const summary = calculateFinancialSummary(records)

  assert.equal(calculateTicketTotals(ticket.items, ticket.products, ticket.tip, date).total, 410)
  assert.equal(calculateTicketServiceAndTipTotal(ticket.items, ticket.tip, date), 210)
  assert.equal(summary.serviceRevenue, 180)
  assert.equal(summary.productRevenue, 200)
  assert.equal(summary.tips, 30)
  assert.equal(summary.barbers.Sebastián.netEarnings, 69)
  assert.equal(summary.barbers.David.netEarnings, 69)
  assert.equal(summary.barberPayout, 138)
  assert.equal(summary.managerGrossUtility, 272)
})

test('el corte compartido de hoy asigna la propina solo a Sebastián y David', () => {
  const ticket: Ticket = {
    id:'today-cut',date,timestamp:'',items:[{serviceId:'corte',quantity:1}],products:[],tip:20,total:170,subtotal:150,
    participatingBarbers:['Sebastián','David'],
  }
  const earnings = calculateDailyEarnings([ticket],date)
  assert.equal(earnings.Sebastián.netEarnings,70)
  assert.equal(earnings.David.netEarnings,55)
  assert.equal(earnings['Ángel'].netEarnings,0)
})

test('la propina de cada ticket solo aumenta el pago de sus participantes', () => {
  const tickets: Ticket[] = [
    {id:'shared',date,timestamp:'',items:[{serviceId:'corte',quantity:1}],products:[],tip:20,total:170,subtotal:150,
      participatingBarbers:['Sebastián','David']},
    {id:'solo-angel',date,timestamp:'',items:[{serviceId:'barba',quantity:1}],products:[],tip:9,total:89,subtotal:80,
      participatingBarbers:['Ángel']},
  ]
  const earnings = calculateDailyEarnings(tickets,date)

  assert.equal(earnings.Sebastián.netEarnings,70)
  assert.equal(earnings.David.netEarnings,55)
  assert.equal(earnings['Ángel'].netEarnings,57)
  assert.equal(earnings['Ángel'].grossEarnings,89)
})

test('un ticket sin servicio no asigna su propina a barberos que no participaron en un corte', () => {
  const ticket: Ticket = {
    id:'product-tip',date,timestamp:'',items:[],products:[{id:'polvo',name:'Polvo',amount:200}],
    tip:0.01,total:200.01,subtotal:200,
  }
  const earnings = calculateDailyEarnings([ticket],date)
  assert.deepEqual(Object.values(earnings).map((barber) => barber.grossEarnings),[0,0,0])
})
