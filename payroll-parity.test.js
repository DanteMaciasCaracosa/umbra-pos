import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BARBER_IDS,
  BARBER_KEEP_PERCENT,
  calculateFinancialSummary as calculateServerSummary,
  calculateFinancialPeriods as calculateServerFinancialPeriods,
  calculateDailyFinancialBreakdownForRange as calculateServerBreakdown,
  calculateTicketAmounts,
  getBarberKeepPercent as getServerBarberKeepPercent,
} from './server/payroll.js'
import {
  BARBERS,
  BARBER_KEEP_PERCENT as CLIENT_BARBER_KEEP_PERCENT,
  calculateFinancialSummary as calculateClientSummary,
  calculateGananciaTodos,
  calculateNetProfit,
  calculateTicketTotals,
  OWNERS,
  getBarberKeepPercent as getClientBarberKeepPercent,
  getBarbersForDate,
  getTicketBarbers,
  normalizeBarberSelection,
} from './src/utils/calculations.ts'

const scenarios = [
  {
    date: '2026-10-06',
    record: {
      tickets: [
        {id:'fractional-1',items:[{serviceId:'corte',quantity:1}],products:[{id:'producto',amount:20.015}],tip:1.005},
        {id:'fractional-2',items:[{serviceId:'barba',quantity:2}],products:[{id:'otro',amount:0.105}],tip:0.105},
      ],
      expenses:[{id:'g1',amount:15.335}],
    },
    retardos:[{id:1,attendanceDate:'2026-10-06',barberId:'Sebastián',deductionAmount:50}],
  },
  {
    date: '2026-10-02',
    record: {
      tickets:[{id:'old-roster',items:[{serviceId:'corte',quantity:1}],products:[{id:'producto',amount:10.005}],tip:4.115}],
      expenses:[{id:'old-expense',amount:1.005}],
    },
    retardos:[],
  },
  {
    date: '2026-10-21',
    record: {
      tickets: [
        {id:'shared-seb-david',items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
          participatingBarbers:['Sebastián','David']},
        {id:'solo-angel',items:[{serviceId:'barba',quantity:1}],products:[],tip:0,
          participatingBarbers:['Ángel']},
        {id:'legacy-default-all',items:[{serviceId:'ceja',quantity:1}],products:[],tip:0},
      ],
      expenses:[],
    },
    retardos:[],
  },
  {
    date: '2026-12-12',
    record: {
      tickets:[{
        id:'special-saturday-price',
        items:[{serviceId:'corte',quantity:1},{serviceId:'barba',quantity:1}],
        products:[{id:'producto',amount:25}],tip:10,
        participatingBarbers:['Sebastián','David'],
      }],
      expenses:[],
    },
    retardos:[],
  },
]

for (const {date,record,retardos} of scenarios) {
  test(`cliente y servidor coinciden en cantidades y reparto para ${date}`, () => {
    for (const ticket of record.tickets) {
      assert.deepEqual(
        calculateTicketTotals(ticket.items,ticket.products,ticket.tip,date),
        calculateTicketAmounts(ticket.items,ticket.products,ticket.tip,date),
      )
    }
    const client=calculateClientSummary([{date,record}],retardos)
    const server=calculateServerSummary({[date]:record},retardos,date,date)
    assert.deepEqual(client,server)
    assert.ok(Math.abs(server.totalIncome-server.serviceRevenue-server.productRevenue-server.tips)<0.01)
    assert.ok(Math.abs(server.ownerUtility+server.expenses+server.barberPayout-server.totalIncome)<0.01)
    assert.ok(Math.abs(server.managerGrossUtility+server.barberPayout-server.totalIncome)<0.01)
    assert.equal(calculateNetProfit(record.tickets,record.expenses,date,retardos),server.ownerUtility)
    const all=calculateGananciaTodos(record.tickets,record.expenses,date,retardos)
    assert.equal(all.totalIngresos,server.totalIncome)
    assert.equal(all.totalGastos,server.expenses)
    assert.equal(all.gananciaUMBRA,server.managerGrossUtility)
    assert.equal(all.totalBarbersPayout,server.barberPayout)
    assert.equal(all.utilidadDuenos,server.ownerUtility)
    assert.ok(Math.abs(all.owners.reduce((sum,owner)=>sum+owner.amount,0)-Math.max(0,server.ownerUtility))<0.01)
  })
}

test('cada combinación de participantes mantiene idéntico el cálculo cliente/servidor', () => {
  const date = '2026-10-21'
  assert.deepEqual(BARBERS, BARBER_IDS)
  for (let mask = 1; mask < (1 << BARBER_IDS.length); mask++) {
    const participants = BARBER_IDS.filter((_, index) => mask & (1 << index))
    const record = {tickets:[{
      id:`subset-${mask}`,items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:participants,
    }],expenses:[]}
    assert.deepEqual(getTicketBarbers(record.tickets[0],date),participants)
    const client = calculateClientSummary([{date,record}],[])
    const server = calculateServerSummary({[date]:record},[],date,date)
    assert.deepEqual(client,server,`máscara de participantes ${mask}`)
  }
  assert.deepEqual(normalizeBarberSelection(undefined,date),BARBERS,
    'un ticket histórico sin selección conserva el default de tres barberos')
})

test('el redondeo de propinas conserva cada centavo entre los participantes del corte', () => {
  const date='2026-10-21'
  for(const tip of [0.01,0.02,1.01,10.05]){
    const record={tickets:[{id:`tip-${tip}`,items:[{serviceId:'corte',quantity:1}],products:[],tip,
      participatingBarbers:[...BARBER_IDS]}],expenses:[]}
    const client=calculateClientSummary([{date,record}],[])
    const server=calculateServerSummary({[date]:record},[],date,date)
    const distributedTips=Math.round(Object.values(server.barbers)
      .reduce((sum,barber)=>sum+barber.grossEarnings-50,0)*100)/100
    assert.deepEqual(client,server)
    assert.equal(distributedTips,server.tips,`tip ${tip} debe repartirse sin residuo de redondeo`)
  }
})

test('el historial anterior retiene 40% de los servicios de José para UMBRA y paga todas las propinas a los barberos', () => {
  const date='2026-10-02'
  const record={tickets:[{items:[{serviceId:'corte',quantity:1}],products:[],tip:30}],expenses:[]}
  const client=calculateClientSummary([{date,record}],[])
  const server=calculateServerSummary({[date]:record},[],date,date)
  const owners=calculateGananciaTodos(record.tickets,record.expenses,date).owners
  assert.deepEqual(getBarbersForDate(date),['Sebastián','José','David'])
  assert.deepEqual(Object.keys(client.barbers).sort(),['David','José','Sebastián'])
  assert.equal(client.barbers.José.netEarnings,40)
  assert.equal(client.barbers.José.deductions,20)
  assert.equal(client.barbers.José.umbraGenerated,20)
  assert.equal(client.barberPayout,130)
  assert.equal(client.managerGrossUtility,50)
  assert.equal(client.ownerUtility,50)
  assert.deepEqual(client,server)
  assert.deepEqual(OWNERS,[{name:'UMBRA',percent:100}])
  assert.deepEqual(owners,[{name:'UMBRA',percent:100,amount:50}])
})

test('POS y servidor coinciden en la tasa histórica, la nueva tasa y cinco cortes de diciembre', () => {
  assert.deepEqual(BARBER_KEEP_PERCENT,{Sebastián:60,David:60,'Ángel':60})
  assert.deepEqual(CLIENT_BARBER_KEEP_PERCENT,BARBER_KEEP_PERCENT)
  for (const barber of BARBER_IDS) {
    assert.equal(getServerBarberKeepPercent(barber,'2026-12-01'),60)
    assert.equal(getClientBarberKeepPercent(barber,'2026-12-01'),60)
  }
  assert.equal(getServerBarberKeepPercent('Sebastián','2026-11-30'),80)
  assert.equal(getClientBarberKeepPercent('Sebastián','2026-11-30'),80)

  const date='2026-12-01'
  const record={tickets:Array.from({length:5},(_,index)=>({
    id:`parity-december-${index}`,
    items:[{serviceId:'corte',quantity:1}],
    products:[],
    tip:0,
    participatingBarbers:['Sebastián'],
  })),expenses:[]}
  const client=calculateClientSummary([{date,record}],[])
  const server=calculateServerSummary({[date]:record},[],date,date)

  assert.deepEqual(client,server)
  assert.equal(client.serviceRevenue,900)
  assert.equal(client.barbers.Sebastián.netEarnings,540)
  assert.equal(client.barbers.Sebastián.umbraGenerated,360)
  assert.equal(client.managerGrossUtility,360)
})

test('la paridad de resumen por rango conserva ambas comisiones y ambos precios alrededor del corte',()=>{
  const before='2026-11-30'
  const after='2026-12-01'
  const records={
    [before]:{tickets:[{id:'historical',items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:['Sebastián']}],expenses:[]},
    [after]:{tickets:[{id:'effective',items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:['Sebastián']}],expenses:[]},
  }
  const client=calculateClientSummary(
    Object.entries(records).map(([date,record])=>({date,record})),[],
  )
  const server=calculateServerSummary(records,[],before,after)

  assert.deepEqual(client,server)
  assert.equal(server.serviceRevenue,330)
  assert.equal(server.barbers.Sebastián.netEarnings,228)
  assert.equal(server.barbers.Sebastián.umbraGenerated,102)
})

test('POS, backend y reportes coinciden con un ticket mixto posterior al cambio',()=>{
  const date='2026-12-01'
  const record={tickets:[{
    id:'mixed-december',
    items:[{serviceId:'corte',quantity:1}],
    products:[{id:'polvo',name:'Polvo',amount:200,quantity:1,cost:116.6}],
    tip:30,
    participatingBarbers:['Sebastián','David'],
  }],expenses:[]}
  const client=calculateClientSummary([{date,record}],[])
  const server=calculateServerSummary({[date]:record},[],date,date)

  assert.deepEqual(client,server)
  assert.equal(client.serviceRevenue,180)
  assert.equal(client.productRevenue,200)
  assert.equal(client.tips,30)
  assert.equal(client.barbers.Sebastián.netEarnings,69)
  assert.equal(client.barbers.David.netEarnings,69)
  assert.equal(client.barberPayout,138)
  assert.equal(client.managerGrossUtility,272)
  assert.deepEqual(calculateServerBreakdown({[date]:record},[],date,date),[
    {date,umbraIncome:272,expenses:0},
  ])
})

test('los periodos semanal y mensual que rodean el 1 de diciembre aplican la comisión de cada día',()=>{
  const before='2026-11-30'
  const after='2026-12-01'
  const records={
    [before]:{tickets:[{id:'before',items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:['Sebastián']}],expenses:[]},
    [after]:{tickets:[{id:'after',items:[{serviceId:'corte',quantity:1}],products:[],tip:0,
      participatingBarbers:['Sebastián']}],expenses:[]},
  }
  const server=calculateServerFinancialPeriods(records,[],after)
  const clientWeek=calculateClientSummary(
    Object.entries(records).map(([date,record])=>({date,record})),[],
  )
  const clientDay=calculateClientSummary([{date:after,record:records[after]}],[])

  assert.deepEqual(clientWeek,server.week)
  assert.deepEqual(clientDay,server.day)
  assert.deepEqual(clientDay,server.month)
  assert.equal(server.day.serviceRevenue,180)
  assert.equal(server.day.barberPayout,108)
  assert.equal(server.day.managerGrossUtility,72)
  assert.equal(server.week.serviceRevenue,330)
  assert.equal(server.week.barberPayout,228)
  assert.equal(server.week.managerGrossUtility,102)
  assert.equal(server.month.serviceRevenue,180)
  assert.equal(server.month.barberPayout,108)
  assert.deepEqual(calculateServerBreakdown(records,[],before,after),[
    {date:before,umbraIncome:30,expenses:0},
    {date:after,umbraIncome:72,expenses:0},
  ])
})
