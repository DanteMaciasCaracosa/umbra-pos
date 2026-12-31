import assert from 'node:assert/strict'
import test from 'node:test'
import type { CitaAdmin, DailyRecord, Ticket } from '../types'
import type { WaitlistCliente } from '../utils/adminApi'
import {
  agruparCitas, avanceFases, barrasDe, completa, cuandoFue, dicho, enOrden, enSilla, enlaceTel, estadoCita, faltaPara, finDeMes, frecuentes, gastosDe, hora, horaLibre, iniciales, lunesDe, masDias, masMeses,
  periodo, pesos, porHora, queSeHizo, registrosDe, renglonesDe, telefonoCorto, textoFase, textoRango, tonoMinutos,
} from './reglas.ts'
import { getCleaningRotationWeeks } from '../utils/cleaningRotation.js'

const HOY = '2026-12-30'
const mx = (h: string, d = HOY) => `${d}T${h}:00-06:00`
const AHORA = Date.parse(mx('15:52'))
const cita = (id: number, h: string, x: Partial<CitaAdmin> = {}): CitaAdmin => ({ id, inicio: mx(h), fin: mx(h), status_cita: 'pendiente', fecha_creacion: null, ...x })
const ticket = (id: string, servicios: string[], x: Partial<Ticket> = {}): Ticket => ({ id, date: HOY, timestamp: mx('12:00'), items: servicios.map((serviceId) => ({ serviceId, quantity: 1 })), products: [], tip: 0, total: 0, subtotal: 0, ...x })

test('dinero: solo escribe centavos cuando existen', () => {
  assert.equal(pesos(1234), '$1,234')
  assert.equal(pesos(1234.5), '$1,234.50')
  assert.equal(pesos(-20), '−$20')
  assert.equal(pesos(0), '$0')
  assert.equal(pesos(-0.001), '$0')
  assert.equal(pesos(0.1 + 0.2), '$0.30')
})

test('fechas y horas de México', () => {
  assert.equal(masDias('2026-12-31', 1), '2027-01-01')
  assert.equal(lunesDe('2026-12-27'), '2026-12-21')
  assert.equal(finDeMes('2028-02'), '2028-02-29')
  assert.equal(masMeses('2026-12', 1), '2027-01')
  assert.equal(dicho('2026-12-29', HOY), 'Ayer')
  assert.equal(dicho('2027-01-02', HOY), 'Sábado 2')
  assert.equal(dicho('2025-12-31', HOY), 'Miércoles 31 de diciembre de 2025')
  assert.equal(textoRango('2026-12-14', '2026-12-19'), '14 al 19 de diciembre')
  assert.equal(textoRango('2026-11-30', '2026-12-02'), '30 de noviembre al 2 de diciembre')
  assert.equal(hora('2026-12-30T21:40:00.000Z'), '3:40')
  assert.equal(hora('no es fecha'), '')
})

test('teléfonos: se leen cortos y se marcan sin el 1 de WhatsApp', () => {
  assert.equal(telefonoCorto('+5214431234567'), '443 123 4567')
  assert.equal(enlaceTel('+5214431234567'), 'tel:+524431234567')
  assert.equal(enlaceTel('4431234567'), 'tel:+524431234567')
  assert.equal(enlaceTel('+16193744428'), 'tel:+16193744428')
  assert.equal(iniciales('  óscar  león (vip)'), 'ÓL')
  assert.equal(iniciales('🔥 Kevin'), 'K')
})

test('estado de la cita según la hora', () => {
  assert.equal(estadoCita(cita(1, '16:00'), AHORA), 'proxima')
  assert.equal(estadoCita(cita(1, '15:00'), AHORA), 'servicio')
  assert.equal(estadoCita(cita(1, '14:00'), AHORA), 'sin-registrar')
  assert.equal(estadoCita(cita(1, '15:00', { visit_registered: true }), AHORA), 'asistio')
  assert.equal(estadoCita(cita(1, '12:00', { status_cita: 'inasistencia' }), AHORA), 'falta')
  assert.equal(estadoCita(cita(1, '12:00', { status_cita: 'cancelada_google' }), AHORA), 'cancelada')
})

test('en la silla va quien está por terminar', () => {
  const lista = [cita(3, '15:40'), cita(1, '15:00'), cita(2, '15:20'), cita(4, '16:00')]
  assert.equal(enSilla(lista, AHORA)?.id, 1)
  assert.equal(enSilla([cita(4, '16:00')], AHORA), null)
  assert.equal(textoFase(52), 'Fase 3, con Sebastián')
  assert.equal(textoFase(0), 'Fase 1, con Ángel')
  assert.deepEqual(avanceFases(30), [100, 50, 0])
  assert.deepEqual([60, 61, 70, 71].map(tonoMinutos), ['bien', 'aviso', 'aviso', 'mal'])
  assert.equal(faltaPara(mx('16:00'), AHORA), 'Llega en 8 min')
  assert.equal(faltaPara(mx('18:02'), AHORA), 'Llega en 2 h 10 min')
})

test('citas de hoy: en servicio, pasadas de la más cercana a la más lejana y las que vienen al final', () => {
  const lista = [cita(1, '11:00', { status_cita: 'finalizada' }), cita(2, '14:00'), cita(3, '15:40'), cita(4, '17:00'), cita(5, '16:00')]
  assert.deepEqual(agruparCitas(lista, HOY, HOY, AHORA).map((g) => [g.titulo, g.citas.map((x) => x.id)]), [['En servicio', [3]], ['Ya pasaron', [2, 1]], ['Más tarde', [5, 4]]])
  assert.deepEqual(agruparCitas(lista, '2026-12-29', HOY, AHORA).map((g) => g.titulo), [''])
  assert.deepEqual(agruparCitas([], HOY, HOY, AHORA), [])
})

test('lista de espera: la hora que se está ofreciendo y a qué grupos', () => {
  const o = (m: string, x = {}) => ({ time: '16:40', slotKey: '2026-12-31T16:40', notifiedAt: mx(m), ...x })
  const persona = (i: number, ofertas: WaitlistCliente['offered_times'] = []): WaitlistCliente => ({ id: String(i), nombre: `P${i}`, status: 'waiting', offered_time: null, offered_times: ofertas })
  const lista = Array.from({ length: 12 }, (_, i) => persona(i, i < 5 ? [o('15:46')] : []))
  const libre = horaLibre(lista, AHORA)
  assert.equal(libre?.hora, '4:40')
  assert.deepEqual(libre?.grupos.map(Boolean), [true, false, false])
  assert.equal(horaLibre(lista, AHORA + 20 * 60_000), null, 'pasado el tiempo ya no se está ofreciendo')
  assert.equal(horaLibre([persona(1, [o('15:46', { customerResponse: 'booked' })])], AHORA), null)
  assert.equal(horaLibre([], AHORA), null)
})

test('lo que se hizo en la visita', () => {
  assert.equal(queSeHizo(ticket('1', ['barba', 'corte'])), 'Corte y barba')
  assert.equal(queSeHizo(ticket('1', ['corte'], { products: [{ id: 'polvo', name: 'Polvo', amount: 400, quantity: 2 }] })), 'Corte y polvo × 2')
  assert.equal(queSeHizo(ticket('1', [], { tip: 20 })), 'Propina')
  assert.deepEqual(enOrden(['Sebastián', 'José', 'David', 'Ángel'], (x) => x), ['Ángel', 'David', 'Sebastián', 'José'])
})

test('registros: cuentas por servicio y dinero del rango', () => {
  const dia = (date: string, tickets: Ticket[], expenses: DailyRecord['expenses'] = []): DailyRecord => ({ date, tickets, expenses, isClosed: false })
  const records = {
    '2026-12-28': dia('2026-12-28', [ticket('a', ['corte', 'barba']), ticket('b', ['corte'])], [{ id: 'g', date: '2026-12-28', timestamp: mx('12:00'), description: 'agua', amount: 90 }]),
    '2026-12-29': dia('2026-12-29', [ticket('c', ['corte'], { products: [{ id: 'polvo', name: 'Polvo', amount: 200, quantity: 1 }], tip: 20 })]),
    [HOY]: dia(HOY, [ticket('d', ['corte'])]),
  }
  const r = registrosDe(records, [], '2026-12-28', '2026-12-29')
  assert.deepEqual([r.cuenta.corte, r.cuenta.barba, r.cuenta.polvo, r.tickets.length], [3, 1, 1, 3])
  assert.equal(r.resumen.totalIncome, 840)
  assert.equal(r.resumen.expenses, 90)
  assert.equal(r.dias.reduce((n, x) => n + x.ventas, 0), r.resumen.totalIncome)
  assert.equal(registrosDe(records, [], '2026-01-01', '2026-01-31').resumen.ticketCount, 0)
})

test('barras del dashboard: día, semana o mes, sin perder ventas', () => {
  const dias = Array.from({ length: 30 }, (_, i) => ({ fecha: `2026-12-${String(i + 1).padStart(2, '0')}`, ventas: 10, umbra: 0, tickets: 1 }))
  assert.equal(barrasDe(dias, '2026-12-28', HOY).titulo, 'Ventas por día')
  const semanas = barrasDe(dias, '2026-12-01', HOY)
  assert.deepEqual(semanas.barras.map((x) => x.etiqueta), ['1-6', '7-13', '14-20', '21-27', '28-30'])
  assert.equal(semanas.barras.reduce((n, x) => n + x.valor, 0), 300)
  assert.deepEqual(barrasDe(dias, '2026-10-01', HOY).barras.map((x) => [x.etiqueta, x.valor]), [['oct', 0], ['nov', 0], ['dic', 300]])
})

test('gastos frecuentes: los guardados y los que más se repiten, sin acentos ni mayúsculas repetidas', () => {
  const g = (id: string, description: string) => ({ id, date: HOY, timestamp: mx('12:00'), description, amount: 1 })
  const records = { '2026-12-20': { date: '2026-12-20', tickets: [], expenses: [g('1', 'agua'), g('2', 'Insumos'), g('3', 'insúmos'), g('4', 'Agua '), g('5', 'agua'), g('6', 'Foco')], isClosed: true } }
  assert.deepEqual(frecuentes(records, HOY, ['Velador'], []), ['Velador', 'Agua', 'Insúmos'])
  assert.deepEqual(frecuentes(records, HOY, [], ['AGUA']), ['Insúmos'])
})

test('las citas se juntan por hora y dentro de cada hora van por minuto', () => {
  const g = porHora(['2026-12-30T15:40:00-06:00', '2026-12-30T15:20:00-06:00', '2026-12-30T14:00:00-06:00', '2026-12-30T12:05:00-06:00'], (x) => x)
  assert.deepEqual(g.map((x) => [x.h, x.lista.map((y) => y.min)]), [['3', ['20', '40']], ['2', ['00']], ['12', ['05']]])
})

test('el recibo lista cada servicio con el precio de ese día', () => {
  const ticket = { items: [{ serviceId: 'barba', quantity: 1 }, { serviceId: 'corte', quantity: 2 }], products: [{ id: 'polvo', name: 'Polvo ($200 c/u)', amount: 400, quantity: 2 }], tip: 50 }
  assert.deepEqual(renglonesDe(ticket, '2026-12-30'), [['Corte × 2', 360], ['Barba', 80], ['Polvo × 2', 400], ['Propina', 50]])
  assert.deepEqual(renglonesDe({ ...ticket, products: [], tip: 0 }, '2026-12-31')[0], ['Corte × 2', 400])
})

test('la hora de la visita se reparte entre los que atienden', () => {
  assert.equal(textoFase(25, ['Ángel', 'David', 'Sebastián']), 'Fase 2, con David')
  assert.equal(textoFase(35, ['Ángel', 'David']), 'Fase 2, con David')
  assert.equal(textoFase(80, ['Ángel', 'David']), 'Fase 2, con David')
  assert.equal(textoFase(10, ['Ángel']), 'Con Ángel')
  assert.deepEqual(avanceFases(45, 4), [100, 100, 100, 0])
  assert.deepEqual(avanceFases(30, 3), [100, 50, 0])
})

test('la limpieza se turna parejo cuando cambia el equipo, y sigue igual con los tres de siempre', () => {
  const semanas = (equipo: string[]) => getCleaningRotationWeeks('2026-12-28', 12, () => equipo)
  assert.deepEqual(semanas(['Ángel', 'David', 'Sebastián']), getCleaningRotationWeeks('2026-12-28', 12))
  for (const equipo of [['Ana', 'Beto'], ['Ana', 'Beto', 'Caro'], ['Ana', 'Beto', 'Caro', 'Dani']]) {
    const turnos = new Map(equipo.map((x) => [x, 0]))
    for (const s of semanas(equipo)) {
      assert.notEqual(s.monday[0].barber, s.monday[1].barber)
      assert.notDeepEqual(s.monday[0].tasks, s.monday[1].tasks)
      for (const x of [...s.monday, s.thursday]) turnos.set(x.barber, turnos.get(x.barber)! + 1)
    }
    assert.equal(new Set(turnos.values()).size, 1, equipo.join())
  }
  assert.equal(semanas(['Ana'])[0].monday[0].tasks.length, 4)
  // Una baja a media semana: el lunes fue con tres y el jueves ya con dos.
  const [semana] = getCleaningRotationWeeks('2026-12-28', 1, (k) => (k < '2026-12-30' ? ['Ángel', 'David', 'Sebastián'] : ['Ángel', 'David']))
  assert.ok(['Ángel', 'David'].includes(semana.thursday.barber))
})

test('gastos: por mes, del más nuevo al más viejo, y con la fecha completa', () => {
  const gasto = (id: string, amount: number, timestamp: string) => ({ id, date: '', timestamp, description: id, amount })
  const dia = (date: string, expenses: ReturnType<typeof gasto>[]): DailyRecord => ({ date, tickets: [], expenses } as unknown as DailyRecord)
  const r = {
    '2026-11-30': dia('2026-11-30', [gasto('agua', 90, mx('13:20', '2026-11-30'))]),
    '2026-12-01': dia('2026-12-01', []),
    '2026-12-02': dia('2026-12-02', [gasto('luz', 100, mx('11:05', '2026-12-02')), gasto('renta', 50.5, mx('18:00', '2026-12-02'))]),
    '2026-12-31': dia('2026-12-31', [gasto('mañana', 5, mx('11:00', '2026-12-31'))]),
  }
  const meses = gastosDe(r, '2026-11-01', HOY)
  assert.deepEqual(meses.map((m) => [m.mes, m.total, m.lista.map((x) => x.id)]), [['2026-12', 150.5, ['renta', 'luz']], ['2026-11', 90, ['agua']]])
  assert.equal(cuandoFue(meses[1].lista[0]), 'Lunes 30 de noviembre de 2026, 1:20')
  assert.equal(cuandoFue({ date: '2026-12-02', timestamp: mx('11:00') }), 'Miércoles 2 de diciembre de 2026')
  assert.equal(cuandoFue({ date: '2026-12-02', timestamp: '' }), 'Miércoles 2 de diciembre de 2026')
  assert.equal(completa('2026-11-13'), 'Viernes 13 de noviembre de 2026')
})

test('el periodo se lee con mes, día o rango, y siempre con el año', () => {
  assert.equal(periodo('2026-12-01', HOY, HOY), 'Diciembre 2026')
  assert.equal(periodo('2026-11-01', '2026-11-30', HOY), 'Noviembre 2026')
  assert.equal(periodo('2026-12-29', '2026-12-29', HOY), 'Martes 29 de diciembre de 2026')
  assert.equal(periodo('2026-12-21', '2026-12-27', HOY), '21 al 27 de diciembre de 2026')
  assert.equal(periodo('2026-11-28', '2026-12-05', HOY), '28 de noviembre al 5 de diciembre de 2026')
  assert.equal(periodo('2026-12-28', '2027-01-03', '2027-01-08'), '28 de diciembre de 2026 al 3 de enero de 2027')
})
