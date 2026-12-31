import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COMMISSION_CHANGE_START_DATE,
  calculateDailyFinancialBreakdown,
  calculateDailyFinancialBreakdownForRange,
  calculateFinancialPeriods,
  calculateFinancialSummary,
  calculateRetardo,
  calculateRetardoForDate,
  dailyBarberPayoutsForGerente,
  financialSummaryForGerente,
  getBarberKeepPercent,
  getBarbersForDate,
  getServicePrice,
  calculateTicketAmounts,
} from './payroll.js'

const now = new Date('2026-10-12T16:00:00.000Z') // 10:00 a. m. en Morelia

test('el descuento empieza a las 9:10 y aumenta por cada bloque iniciado de diez minutos', () => {
  assert.equal(calculateRetardo('Sebastián', '09:09', now).deductionAmount, 0)
  assert.equal(calculateRetardo('Sebastián', '09:09', now).eligible, false)
  assert.equal(calculateRetardo('Sebastián', '09:10', now).deductionAmount, 50)
  assert.equal(calculateRetardo('Sebastián', '09:19', now).deductionAmount, 50)
  assert.equal(calculateRetardo('Sebastián', '09:20', now).deductionAmount, 100)
  assert.equal(calculateRetardo('Sebastián', '10:01', now).ok, false)
})

test('corregir un retardo histórico calcula el mismo descuento para su fecha sin usar la hora actual', () => {
  const correction = calculateRetardoForDate('David', '09:25', '2026-10-10', now)
  assert.equal(correction.ok, true)
  assert.equal(correction.attendanceDate, '2026-10-10')
  assert.equal(correction.lateMinutes, 25)
  assert.equal(correction.deductionAmount, 100)
  assert.equal(calculateRetardoForDate('David', '10:01', '2026-10-12', now).ok, false,
    'la hora de un retardo del día actual no puede estar en el futuro')
  assert.equal(calculateRetardoForDate('David', '09:25', '2026-10-13', now).ok, false,
    'no se puede registrar ni corregir un retardo de una fecha futura')
})

test('el API exporta precios históricos y vigentes para validar tickets', () => {
  assert.equal(getServicePrice('corte', '2026-08-09'), 130)
  assert.equal(getServicePrice('corte', '2026-08-10'), 150)
  assert.equal(getServicePrice('servicio-desconocido', '2026-10-12'), 0)
})

test('el corte cambia a $180 MXN el 1 de diciembre sin alterar los otros precios', () => {
  assert.equal(getServicePrice('corte', '2026-11-30'), 150)
  assert.equal(getServicePrice('corte', '2026-12-01'), 180)
  assert.equal(getServicePrice('corte', '2026-12-12'), 200)
  assert.equal(getServicePrice('corte', '2026-12-19'), 200)
  assert.equal(getServicePrice('corte', '2026-12-24'), 200)
  assert.equal(getServicePrice('corte', '2026-12-31'), 200)
  assert.equal(getServicePrice('corte', '2026-12-13'), 180)
  assert.equal(getServicePrice('corte', '2026-12-26'), 180)
  assert.equal(getServicePrice('barba', '2026-12-01'), 80)
  assert.equal(getServicePrice('bigote', '2026-12-01'), 50)
  assert.equal(getServicePrice('rasurado', '2026-12-01'), 30)
  assert.equal(getServicePrice('ceja', '2026-12-01'), 40)
  assert.equal(getServicePrice('corte'), 180)
})

test('el corte especial de $200 se limita a sus dos fechas y mantiene el reparto 60/40', () => {
  const date = '2026-12-19'
  const ticket = {
    items: [{serviceId: 'corte', quantity: 1}],
    products: [],
    tip: 0,
    participatingBarbers: ['Sebastián'],
  }
  const totals = calculateTicketAmounts(ticket.items, ticket.products, ticket.tip, date)
  const summary = calculateFinancialSummary({
    [date]: {tickets: [ticket], expenses: []},
  }, [], date, date)

  assert.equal(totals.serviceSubtotal, 200)
  assert.equal(totals.total, 200)
  assert.equal(summary.barbers.Sebastián.netEarnings, 120)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 80)
  assert.equal(summary.managerGrossUtility, 80)
})

test('la tasa vigente es 60% para todos y el 80% de Sebastián sólo se conserva antes del 1 de diciembre', () => {
  assert.equal(COMMISSION_CHANGE_START_DATE, '2026-12-01')
  assert.deepEqual(getBarbersForDate('2026-12-01'), ['Sebastián', 'David', 'Ángel'])
  for (const barber of getBarbersForDate('2026-12-01')) {
    assert.equal(getBarberKeepPercent(barber, '2026-12-01'), 60)
  }
  assert.equal(getBarberKeepPercent('Sebastián', '2026-11-30'), 80)
  assert.equal(getBarberKeepPercent('Sebastián', '2026-10-04'), 80)
  assert.equal(getBarberKeepPercent('David', '2026-11-30'), 60)
  assert.equal(getBarberKeepPercent('Sebastián'), 60)
})

test('desde diciembre cinco cortes individuales de Sebastián pagan 60% y generan 40% para UMBRA', () => {
  const date = '2026-12-01'
  const tickets = Array.from({length: 5}, (_, index) => ({
    id: `december-sebastian-cut-${index}`,
    items: [{serviceId: 'corte', quantity: 1}],
    products: [],
    tip: 0,
    participatingBarbers: ['Sebastián'],
  }))
  const summary = calculateFinancialSummary({
    [date]: {tickets, expenses: []},
  }, [], date, date)

  assert.equal(summary.serviceRevenue, 900)
  assert.equal(summary.barbers.Sebastián.netEarnings, 540)
  assert.equal(summary.barbers.Sebastián.deductions, 360)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 360)
  assert.equal(summary.barberPayout, 540)
  assert.equal(summary.managerGrossUtility, 360)
})

test('un ticket mixto cobra $180, entrega toda la propina y no comisiona productos', () => {
  const date = '2026-12-01'
  const ticket = {
    items: [{serviceId: 'corte', quantity: 1}],
    products: [{id: 'polvo', name: 'Polvo', amount: 200, quantity: 1}],
    tip: 30,
    participatingBarbers: ['Sebastián', 'David'],
  }
  assert.equal(calculateTicketAmounts(ticket.items, ticket.products, ticket.tip, date).total, 410)
  const records = {[date]: {tickets: [ticket], expenses: []}}
  const summary = calculateFinancialSummary(records, [], date, date)
  const report = calculateDailyFinancialBreakdownForRange(records, [], date, date)

  assert.equal(summary.serviceRevenue, 180)
  assert.equal(summary.productRevenue, 200)
  assert.equal(summary.tips, 30)
  assert.equal(summary.barbers.Sebastián.netEarnings, 69)
  assert.equal(summary.barbers.David.netEarnings, 69)
  assert.equal(summary.barberPayout, 138)
  assert.equal(summary.managerGrossUtility, 272)
  assert.deepEqual(report, [{date, umbraIncome: 272, expenses: 0}])
})

test('el cambio de comisión y precio sólo afecta las operaciones del 1 de diciembre en adelante', () => {
  const before = '2026-11-30'
  const effective = '2026-12-01'
  const records = {
    [before]: {tickets: [{
      items: [{serviceId: 'corte', quantity: 1}], products: [], tip: 0,
      participatingBarbers: ['Sebastián'],
    }], expenses: []},
    [effective]: {tickets: [{
      items: [{serviceId: 'corte', quantity: 1}], products: [], tip: 0,
      participatingBarbers: ['Sebastián'],
    }], expenses: []},
  }
  const summary = calculateFinancialSummary(records, [], before, effective)

  assert.equal(summary.serviceRevenue, 330)
  assert.equal(summary.barbers.Sebastián.netEarnings, 228)
  assert.equal(summary.barbers.Sebastián.deductions, 102)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 102)
  assert.equal(summary.managerGrossUtility, 102)
  assert.equal(getServicePrice('corte', before), 150)
  assert.equal(getServicePrice('corte', effective), 180)
})

test('cada ticket sin asignación divide servicios y propinas entre el roster y aplica el retardo a su barbero', () => {
  const date = '2026-10-06'
  const records = {
    [date]: {
      tickets: [{ items: [{ serviceId: 'corte', quantity: 1 }],
        products: [{ id: 'producto', amount: 100 }], tip: 20 }],
      expenses: [{ amount: 10 }],
    },
  }
  const retardos = [{ attendanceDate: date, barberId: 'Sebastián', deductionAmount: 100 }]
  const summary = calculateFinancialSummary(records, retardos, date, date)

  assert.equal(summary.barbers.Sebastián.umbraGenerated, 110)
  assert.equal(summary.barbers.Sebastián.netEarnings, -53.33)
  assert.equal(summary.barbers.David.umbraGenerated, 20)
  assert.equal(summary.barbers.David.netEarnings, 36.67)
  assert.equal(summary.barbers['Ángel'].umbraGenerated, 20)
  assert.equal(summary.barbers['Ángel'].netEarnings, 36.66)
  assert.equal(summary.totalIncome, 270)
  assert.equal(summary.barberPayout, 20)
  assert.equal(summary.lateDeductions, 100)
  assert.equal(summary.ownerUtility, 240)
})

test('una venta de Polvo independiente cuenta como producto y no como servicio de barbero', () => {
  const date = '2026-10-21'
  const summary = calculateFinancialSummary({
    [date]: {
      tickets: [{items: [], products: [{id: 'polvo', name: 'Polvo', amount: 200, cost: 116.6, quantity: 1}], tip: 0}],
      expenses: [],
    },
  }, [], date, date)

  assert.equal(summary.productRevenue, 200)
  assert.equal(summary.serviceRevenue, 0)
  assert.equal(summary.totalIncome, 200)
  assert.equal(summary.barberPayout, 0)
  assert.equal(summary.managerGrossUtility, 200)
})

test('reparto igual: el retardo de David va a UMBRA y no altera los otros pagos', () => {
  const date = '2026-10-13'
  const summary = calculateFinancialSummary({
    [date]: {
      tickets: [{ id: 'cut-shared', items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0 }],
      expenses: [],
    },
  }, [
    { attendanceDate: date, barberId: 'David', deductionAmount: 50 },
    { attendanceDate: date, barberId: 'Sebastián', deductionAmount: 100, voidedAt: '2026-10-13T17:00:00.000Z' },
  ], date, date)

  assert.equal(summary.barbers.Sebastián.netEarnings, 40)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 10)
  assert.equal(summary.barbers.David.netEarnings, -20)
  assert.equal(summary.barbers.David.umbraGenerated, 70)
  assert.equal(summary.barbers['Ángel'].netEarnings, 30)
  assert.equal(summary.barbers['Ángel'].umbraGenerated, 20)
  assert.equal(summary.ownerUtility, 100)
  assert.equal(summary.lateDeductions, 50, 'los retardos anulados no entran en el resumen')

  const managerPayouts = dailyBarberPayoutsForGerente(summary)
  assert.equal(managerPayouts.Sebastián, 40)
  assert.equal(managerPayouts.David, -20)
  assert.equal(managerPayouts['Ángel'], 30)
})

test('los tickets compartidos mantienen el reparto igual entre el roster del día', () => {
  const date = '2026-10-06'
  const summary = calculateFinancialSummary({
    [date]: { tickets: [{ items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0 }], expenses: [] },
  }, [], date, date)

  assert.equal(summary.barbers.Sebastián.grossEarnings, 50)
  assert.equal(summary.barbers.David.grossEarnings, 50)
  assert.equal(summary.barbers['Ángel'].grossEarnings, 50)
  assert.equal(summary.ownerUtility, 50)
})

test('el total de pagos y la utilidad cuadran con los importes netos mostrados por barbero', () => {
  const date = '2026-10-06'
  const summary = calculateFinancialSummary({
    [date]: {
      tickets: [
        {items: [{serviceId: 'corte', quantity: 1}], products: [], tip: 0,
          participatingBarbers: ['Sebastián', 'David', 'Ángel']},
        {items: [{serviceId: 'barba', quantity: 1}], products: [], tip: 0,
          participatingBarbers: ['Sebastián', 'David', 'Ángel']},
      ],
      expenses: [{amount: 10}],
    },
  }, [], date, date)

  const displayedPayout = Object.values(summary.barbers).reduce((sum, barber) => sum + barber.netEarnings, 0)
  assert.equal(summary.barberPayout, displayedPayout)
  assert.equal(summary.ownerUtility, summary.totalIncome - summary.expenses - displayedPayout)
})

test('cada una de las siete combinaciones reparte el servicio solo entre los participantes reales', () => {
  const date = '2026-10-21'
  const barbers = ['Sebastián', 'David', 'Ángel']
  const keep = { Sebastián: 0.8, David: 0.6, Ángel: 0.6 }

  for (let mask = 1; mask < (1 << barbers.length); mask++) {
    const participants = barbers.filter((_, index) => mask & (1 << index))
    const ticket = {
      id: `participants-${mask}`,
      items: [{serviceId: 'corte', quantity: 1}],
      products: [],
      tip: 0,
      participatingBarbers: participants,
    }
    const summary = calculateFinancialSummary({
      [date]: {tickets: [ticket], expenses: []},
    }, [], date, date)
    const share = 150 / participants.length
    const expectedPayout = Math.round(participants.reduce((sum, barber) => sum + share * keep[barber], 0) * 100) / 100
    const expectedUmbra = Math.round(participants.reduce((sum, barber) => sum + share * (1 - keep[barber]), 0) * 100) / 100

    assert.equal(summary.serviceRevenue, 150)
    for (const barber of barbers) {
      const barberSummary = summary.barbers[barber]
      const expectedGross = participants.includes(barber) ? share : 0
      const expectedDeduction = participants.includes(barber)
        ? Math.round(share * (1 - keep[barber]) * 100) / 100 : 0
      assert.equal(barberSummary.grossEarnings, expectedGross, `${barber}, máscara ${mask}: ingreso bruto`)
      assert.equal(barberSummary.deductions, expectedDeduction, `${barber}, máscara ${mask}: retención`)
      assert.equal(barberSummary.netEarnings, expectedGross - expectedDeduction,
        `${barber}, máscara ${mask}: pago neto`)
      assert.equal(barberSummary.umbraGenerated, expectedDeduction,
        `${barber}, máscara ${mask}: ingreso UMBRA`)
    }
    assert.equal(summary.barberPayout, expectedPayout)
    assert.equal(summary.managerGrossUtility, expectedUmbra)
    assert.equal(summary.ownerUtility, expectedUmbra)
  }
})

test('propinas de un ticket se dividen solo entre los participantes del servicio', () => {
  const date = '2026-10-21'
  const summary = calculateFinancialSummary({
    [date]: {tickets: [{
      items: [{serviceId: 'corte', quantity: 1}],
      products: [{id: 'producto', amount: 20}],
      tip: 15,
      participatingBarbers: ['Sebastián', 'David'],
    }], expenses: []},
  }, [], date, date)

  assert.equal(summary.barbers.Sebastián.grossEarnings, 82.5)
  assert.equal(summary.barbers.Sebastián.netEarnings, 67.5)
  assert.equal(summary.barbers.David.grossEarnings, 82.5)
  assert.equal(summary.barbers.David.netEarnings, 52.5)
  assert.equal(summary.barbers['Ángel'].grossEarnings, 0)
  assert.equal(summary.barbers['Ángel'].netEarnings, 0)
  assert.equal(summary.serviceRevenue, 150)
  assert.equal(summary.productRevenue, 20)
  assert.equal(summary.tips, 15)
  assert.equal(summary.totalIncome, 185)
  assert.equal(summary.barberPayout, 120)
  assert.equal(summary.managerGrossUtility, 65)
  assert.equal(summary.ownerUtility, 65)
})

test('un corte de $150 con $20 de propina solo para Sebastián y David no paga propina a Ángel', () => {
  const date = '2026-11-06'
  const summary = calculateFinancialSummary({
    [date]: {tickets:[{items:[{serviceId:'corte',quantity:1}],products:[],tip:20,
      participatingBarbers:['Sebastián','David']}],expenses:[]},
  }, [], date, date)

  assert.equal(summary.barbers.Sebastián.netEarnings, 70)
  assert.equal(summary.barbers.David.netEarnings, 55)
  assert.equal(summary.barbers['Ángel'].netEarnings, 0)
  assert.equal(summary.barberPayout, 125)
  assert.equal(summary.ownerUtility, 45)
})

test('las propinas se reparten por ticket en centavos sin incluir no participantes', () => {
  const date = '2026-10-21'
  const summary = calculateFinancialSummary({
    [date]: {tickets:[{items:[{serviceId:'corte',quantity:1}],products:[],tip:0.05,
      participatingBarbers:['Sebastián','David','Ángel']}],expenses:[]},
  }, [], date, date)

  assert.equal(summary.tips, 0.05)
  assert.deepEqual(Object.values(summary.barbers).map(barber => (
    Math.round((barber.grossEarnings - 50) * 100) / 100
  )), [0.02, 0.02, 0.01])
  assert.equal(summary.barberPayout, 100.05)
  assert.equal(summary.managerGrossUtility, 50)
})

test('cada propina respeta los participantes de su propio ticket y una venta sin corte no crea participantes', () => {
  const date = '2026-10-21'
  const summary = calculateFinancialSummary({
    [date]: {tickets:[
      {items:[{serviceId:'corte',quantity:1}],products:[],tip:30,
        participatingBarbers:['Sebastián','David']},
      {items:[{serviceId:'barba',quantity:1}],products:[],tip:9,
        participatingBarbers:['Ángel']},
      {items:[],products:[{id:'polvo',amount:200}],tip:0.01},
    ],expenses:[]},
  }, [], date, date)

  assert.equal(summary.barbers.Sebastián.grossEarnings, 90)
  assert.equal(summary.barbers.Sebastián.netEarnings, 75)
  assert.equal(summary.barbers.David.grossEarnings, 90)
  assert.equal(summary.barbers.David.netEarnings, 60)
  assert.equal(summary.barbers['Ángel'].grossEarnings, 89)
  assert.equal(summary.barbers['Ángel'].netEarnings, 57)
  assert.equal(summary.tips, 39.01)
  assert.equal(summary.barberPayout, 192)
})

test('la selección por ticket se refleja sin mezclar días en los resúmenes diarios, semanales y mensuales', () => {
  const partialDay = '2026-10-21'
  const fullDay = '2026-10-22'
  const records = {
    [partialDay]: {tickets:[{
      items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:['Sebastián','David'],
    }],expenses:[]},
    [fullDay]: {tickets:[{
      items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:['Sebastián','David','Ángel'],
    }],expenses:[]},
  }
  const periods = calculateFinancialPeriods(records, [], partialDay)
  assert.equal(periods.day.serviceRevenue, 150)
  assert.equal(periods.day.barbers['Ángel'].grossEarnings, 0)
  assert.equal(periods.day.barbers['Ángel'].netEarnings, 0)
  assert.equal(periods.day.barberPayout, 105)
  assert.equal(periods.day.managerGrossUtility, 45)
  assert.equal(periods.week.serviceRevenue, 300)
  assert.equal(periods.week.barberPayout, 205)
  assert.equal(periods.week.managerGrossUtility, 95)
  assert.equal(periods.month.serviceRevenue, 300)
  assert.equal(periods.month.barberPayout, 205)
  assert.equal(periods.month.ownerUtility, 95)
})

test('el historial anterior retiene 40% de los servicios de José para UMBRA y paga toda la propina a los barberos', () => {
  const date = '2026-10-02'
  const summary = calculateFinancialPeriods({
    [date]: { tickets: [{ items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 30 }], expenses: [] },
  }, [], date).day

  assert.deepEqual(Object.keys(summary.barbers).sort(), ['David', 'José', 'Sebastián'])
  assert.equal(summary.barbers.Sebastián.netEarnings, 50)
  assert.equal(summary.barbers.Sebastián.umbraGenerated, 10)
  assert.equal(summary.barbers.José.grossEarnings, 60)
  assert.equal(summary.barbers.José.deductions, 20)
  assert.equal(summary.barbers.José.umbraGenerated, 20)
  assert.equal(summary.barbers.José.netEarnings, 40)
  assert.equal(summary.barbers.David.netEarnings, 40)
  assert.equal(summary.barberPayout, 130)
  assert.equal(summary.managerGrossUtility, 50)
  assert.equal(summary.ownerUtility, 50)
})

test('los resúmenes día, semana y mes respetan sus límites de fecha', () => {
  const records = {
    '2026-10-02': { tickets: [{ items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0 }], expenses: [] },
    '2026-10-06': { tickets: [{ items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0 }], expenses: [] },
  }
  const periods = calculateFinancialPeriods(records, [], '2026-10-06')

  assert.equal(periods.day.ticketCount, 1)
  assert.equal(periods.week.ticketCount, 1)
  assert.equal(periods.month.ticketCount, 2)
  assert.equal(periods.month.totalIncome, 300)
})

test('el desglose diario muestra lo generado para UMBRA antes de gastos y registra retenciones por retardo', () => {
  const records = {
    '2026-10-06': {
      tickets: [{
        items: [{serviceId: 'corte', quantity: 1}],
        products: [{amount: 200}],
        tip: 20,
        participatingBarbers: ['Sebastián'],
      }],
      expenses: [{amount: 50}],
    },
  }
  const retardos = [
    {attendanceDate: '2026-10-06', barberId: 'Sebastián', deductionAmount: 10},
    {attendanceDate: '2026-10-07', barberId: 'Ángel', deductionAmount: 5},
  ]

  assert.deepEqual(calculateDailyFinancialBreakdown(records, retardos, '2026-10'), [
    {date: '2026-10-06', umbraIncome: 240, expenses: 50},
    {date: '2026-10-07', umbraIncome: 5, expenses: 0},
  ])
  assert.deepEqual(calculateDailyFinancialBreakdown(records, retardos, '2026-13'), [])
})

test('el desglose diario por rango incluye solo las fechas solicitadas', () => {
  const records = {
    '2026-10-31': {tickets: [], expenses: [{amount: 100}]},
    '2026-11-01': {
      tickets: [{items: [{serviceId: 'corte', quantity: 1}], products: [], tip: 0}],
      expenses: [{amount: 30}],
    },
    '2026-11-02': {tickets: [], expenses: [{amount: 10}]},
  }
  const retardos = [{attendanceDate: '2026-11-02', barberId: 'Ángel', deductionAmount: 5}]

  assert.deepEqual(calculateDailyFinancialBreakdownForRange(
    records, retardos, '2026-11-01', '2026-11-02'
  ), [
    {date: '2026-11-01', umbraIncome: 50, expenses: 30},
    {date: '2026-11-02', umbraIncome: 5, expenses: 10},
  ])
  assert.deepEqual(calculateDailyFinancialBreakdownForRange(records, retardos, '2026-11-02', '2026-11-01'), [])
})

test('el desglose por barbero calcula semana y mes desde el día histórico seleccionado', () => {
  const ticket = () => ({ items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0 })
  const records = {
    '2026-10-15': { tickets: [ticket()], expenses: [] },
    '2026-10-21': { tickets: [ticket()], expenses: [] },
    '2026-10-23': { tickets: [ticket()], expenses: [] },
    '2026-10-26': { tickets: [ticket()], expenses: [] },
  }
  const periods = calculateFinancialPeriods(records, [], '2026-10-21')

  assert.equal(periods.day.ticketCount, 1)
  assert.equal(periods.day.barbers.Sebastián.umbraGenerated, 10)
  assert.equal(periods.day.barbers.David.umbraGenerated, 20)
  assert.equal(periods.day.barbers['Ángel'].umbraGenerated, 20)
  assert.equal(periods.week.ticketCount, 2)
  assert.equal(periods.week.barbers.Sebastián.umbraGenerated, 20)
  assert.equal(periods.week.barbers.David.umbraGenerated, 40)
  assert.equal(periods.week.barbers['Ángel'].umbraGenerated, 40)
  assert.equal(periods.month.ticketCount, 4)
  assert.equal(periods.month.barbers.Sebastián.umbraGenerated, 40)
  assert.equal(periods.month.barbers.David.umbraGenerated, 80)
  assert.equal(periods.month.barbers['Ángel'].umbraGenerated, 80)
})

test('la respuesta financiera del gerente solo contiene pagos diarios netos por barbero', () => {
  const date = '2026-10-06'
  const full = calculateFinancialPeriods({
    [date]: {
      tickets: [{ items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0 }],
      expenses: [{ amount: 50 }],
    },
  }, [{ attendanceDate: date, barberId: 'Sebastián', deductionAmount: 50 }], date)
  const safe = financialSummaryForGerente(date, full.day)

  assert.deepEqual(Object.keys(safe).sort(), ['barberEarnings', 'date'])
  assert.equal(safe.date, date)
  assert.equal(safe.barberEarnings.Sebastián, full.day.barbers.Sebastián.netEarnings)
  assert.equal(safe.barberEarnings.David, 30)
  assert.equal(safe.barberEarnings['Ángel'], 30)
  assert.equal('umbraEarnings' in safe, false)
  assert.equal('ownerUtility' in safe, false)
})
