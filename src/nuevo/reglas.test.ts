import assert from 'node:assert/strict'
import test from 'node:test'
import type { CitaAdmin, DailyRecord, Ticket } from '../types'
import type { WaitlistCliente } from '../utils/adminApi'
import {
  agendaDelDia, colorIdDeCita, avanceFases, barrasDe, completa, cuandoFue, dicho, enFila, enInicio, enOrden, enlaceTel, estadoCita, faltaPara, finDeMes, frecuentes, gastosDe, hora, horaLibre, iniciales, lunesDe, masDias, masMeses,
  colaDe, cubrirLimpieza, horaDeLugar, horaTexto, periodo, pesos, queSeHizo, repartoLimpieza, registrosDe, renglonesDe, telefonoCorto, textoFase, textoRango, tonoMinutos, turnoDelDia, ventasDeProductos, sillaDe } from './reglas.ts'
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
  assert.equal(hora('2026-12-30T21:40:00.000Z'), '3:40\u00a0p.m.')
  assert.equal(hora(mx('00:05')), '12:05\u00a0a.m.')
  assert.equal(hora(mx('12:00')), '12:00\u00a0p.m.')
  assert.deepEqual(['00:00', '09:05', '12:30', '19:00', ''].map(horaTexto), ['12:00\u00a0a.m.', '9:05\u00a0a.m.', '12:30\u00a0p.m.', '7:00\u00a0p.m.', ''])
  assert.equal(horaDeLugar('2026-12-31T17:20'), '5:20\u00a0p.m.')
  assert.equal(horaDeLugar('2026-12-31 17:20:00'), '5:20\u00a0p.m.')
  assert.equal(horaDeLugar('2026-12-31'), '')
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

test('el inicio sigue el orden del POS anterior: las recientes arriba y las demás por hora', () => {
  const a = (h: string) => Date.parse(mx(h))
  const lista = ['09:00', '09:20', '09:40', '10:00', '10:20', '10:40', '11:00', '11:20', '16:00', '12:00'].map((h, i) => cita(i + 1, h))
  const ids = (x: ReturnType<typeof enInicio>) => [x.recientes.map((y) => y.id), x.demas.map((y) => y.id)]
  // Las seis que ya empezaron, de la más reciente hacia atrás; luego el resto en orden de hora.
  assert.deepEqual(ids(enInicio(lista, a('11:00'))), [[7, 6, 5, 4, 3, 2], [1, 8, 10, 9]])
  assert.deepEqual(ids(enInicio(lista, a('08:00'))), [[], [1, 2, 3, 4, 5, 6, 7, 8, 10, 9]])
  // Registrar o faltar no la mueve de lugar; cancelar la quita.
  assert.deepEqual(ids(enInicio([cita(1, '09:00', { visit_registered: true }), cita(2, '09:20', { status_cita: 'cancelada' }), cita(3, '09:40', { status_cita: 'inasistencia' })], a('10:00'))), [[3, 1], []])
  assert.deepEqual(enFila([...lista.slice(0, 2), cita(99, '09:10', { status_cita: 'cancelada_google' })]).map((x) => x.id), [1, 2])
})

test('fases y minutos de la visita', () => {
  assert.equal(textoFase(52), 'Fase 3, con Sebastián')
  assert.equal(textoFase(0), 'Fase 1, con Ángel')
  assert.deepEqual(avanceFases(30), [100, 50, 0])
  assert.deepEqual([60, 61, 70, 71].map(tonoMinutos), ['bien', 'aviso', 'aviso', 'mal'])
  assert.equal(faltaPara(mx('16:00'), AHORA), 'Llega en 8 min')
  assert.equal(faltaPara(mx('18:02'), AHORA), 'Llega en 2 h 10 min')
})

test('la agenda del día: citas con el color del calendario, horas bloqueadas y huecos libres', () => {
  const ev = (a: string, b: string, x = {}) => ({ citaId: null, inicio: mx(a), fin: mx(b), diaCompleto: false, colorId: '', titulo: '', ...x })
  const agenda = { calendario: true, colorBase: '#000000', eventos: [ev('09:00', '09:20', { citaId: 1, colorId: '10' }), ev('14:00', '14:40', { titulo: '⛔ Comida', colorId: '3' })] }
  const dia = agendaDelDia(HOY, [cita(1, '09:00'), cita(2, '09:20', { status_cita: 'cancelada' })], agenda)
  // 27 horarios de 9:00 a 5:40, menos el de la cita y los dos de la comida.
  assert.equal(dia.filter((x) => x.tipo === 'libre').length, 24)
  assert.deepEqual(dia.slice(0, 2).map((x) => [x.tipo, x.tipo === 'cita' ? x.colorId : '']), [['cita', '10'], ['libre', '']])
  assert.deepEqual(dia.flatMap((x) => (x.tipo === 'bloqueo' ? [[x.titulo, x.colorId]] : [])), [['Comida', '3']])
  // Sin calendario no se inventan huecos; el fin de semana no se atiende.
  assert.deepEqual(agendaDelDia(HOY, [cita(1, '09:00', { confirmacion: 'ocho-pm' })], { calendario: false, colorBase: '', eventos: [] }).map((x) => [x.tipo, x.tipo === 'cita' ? x.colorId : '']), [['cita', '5']])
  assert.equal(agendaDelDia('2027-01-02', [], { calendario: true, colorBase: '', eventos: [] }).length, 0)
  assert.equal(colorIdDeCita(cita(1, '09:00', { status_cita: 'inasistencia' }), { colorId: '' }), '11')
})

test('lista de espera: la hora que se está ofreciendo y a qué grupos', () => {
  const o = (m: string, x = {}) => ({ time: '16:40', slotKey: '2026-12-31T16:40', notifiedAt: mx(m), ...x })
  const persona = (i: number, ofertas: WaitlistCliente['offered_times'] = []): WaitlistCliente => ({ id: String(i), nombre: `P${i}`, status: 'waiting', offered_time: null, offered_times: ofertas })
  const lista = Array.from({ length: 12 }, (_, i) => persona(i, i < 5 ? [o('15:46')] : []))
  const libre = horaLibre(lista, AHORA)
  assert.equal(libre?.hora, '4:40\u00a0p.m.')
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

test('barras del dashboard: hora, día, semana o mes, sin perder ventas', () => {
  const dias = Array.from({ length: 30 }, (_, i) => ({ fecha: `2026-12-${String(i + 1).padStart(2, '0')}`, ventas: 10, umbra: 0, gastos: 0, tickets: 1 }))
  const de = (a: string, b: string, tickets: Ticket[] = []) => barrasDe({ dias, tickets }, a, b)
  const suma = (x: ReturnType<typeof de>) => [x.barras.reduce((n, y) => n + y.valor, 0), x.barras.reduce((n, y) => n + y.tickets, 0)]
  const semana = de('2026-12-28', HOY)
  assert.deepEqual([semana.titulo, semana.barras.map((x) => x.etiqueta).join()], ['Ventas por día', 'Lun,Mar,Mié'])
  const mes = de('2026-12-01', HOY)
  assert.deepEqual([mes.barras.length, mes.barras.filter((x) => x.etiqueta).map((x) => x.etiqueta).join(), mes.barras[7].texto], [30, '1,8,15,22,29', 'Martes 8 de diciembre de 2026'])
  assert.deepEqual(suma(mes), [300, 30])
  const semanas = de('2026-10-01', HOY)
  assert.equal(semanas.titulo, 'Ventas por semana')
  assert.deepEqual([semanas.barras[0].texto, semanas.barras.filter((x) => x.etiqueta).map((x) => x.etiqueta).join()], ['1 al 4 de octubre de 2026', 'oct,nov,dic'])
  assert.deepEqual(suma(semanas), [300, 30])
  const meses = de('2026-03-10', HOY)
  assert.deepEqual([meses.titulo, meses.barras.length, meses.barras[9].etiqueta, meses.barras[9].texto, meses.barras[0].texto], ['Ventas por mes', 10, 'dic', 'Diciembre 2026', 'Marzo 2026'])
  assert.deepEqual(suma(meses), [300, 30])
  const horas = de(HOY, HOY, [ticket('a', ['corte'], { appointmentStart: mx('11:20') }), ticket('b', ['corte'], { appointmentStart: mx('13:00') }), ticket('c', ['corte'], { appointmentStart: mx('13:40') })])
  assert.deepEqual(horas.barras.map((x) => [x.etiqueta, x.tickets]), [['11\u00a0a.m.', 1], ['12\u00a0p.m.', 0], ['1\u00a0p.m.', 2]])
  assert.equal(horas.barras[2].texto, '1:00\u00a0p.m. a 2:00\u00a0p.m.')
  assert.equal(horas.barras[2].valor, horas.barras[0].valor * 2)
  assert.deepEqual(de(HOY, HOY).barras, [])
})

test('ventas de productos: las más recientes primero, sueltas o dentro de una visita', () => {
  const polvo = (n: number) => [{ id: 'polvo', name: 'Polvo', amount: 200 * n, quantity: n }]
  const records = {
    '2026-12-29': { date: '2026-12-29', tickets: [ticket('a', ['corte'], { products: polvo(1), appointmentId: 7, timestamp: mx('13:00', '2026-12-29') }), ticket('b', ['corte'])], expenses: [], isClosed: true },
    [HOY]: { date: HOY, tickets: [ticket('c', [], { products: polvo(2), timestamp: mx('10:00') }), ticket('d', [], { products: polvo(1), timestamp: mx('18:00') })], expenses: [], isClosed: false },
  }
  assert.deepEqual(ventasDeProductos(records).map((x) => [x.ticket.id, x.ticket.date, x.nombre, x.monto, x.sola]), [['d', HOY, 'Polvo', 200, true], ['c', HOY, 'Polvo × 2', 400, true], ['a', '2026-12-29', 'Polvo', 200, false]])
  assert.deepEqual(ventasDeProductos({}), [])
})

test('gastos frecuentes: los guardados y los que más se repiten, sin acentos ni mayúsculas repetidas', () => {
  const g = (id: string, description: string) => ({ id, date: HOY, timestamp: mx('12:00'), description, amount: 1 })
  const records = { '2026-12-20': { date: '2026-12-20', tickets: [], expenses: [g('1', 'agua'), g('2', 'Insumos'), g('3', 'insúmos'), g('4', 'Agua '), g('5', 'agua'), g('6', 'Foco')], isClosed: true } }
  assert.deepEqual(frecuentes(records, HOY, ['Velador'], []), ['Velador', 'Agua', 'Insúmos'])
  assert.deepEqual(frecuentes(records, HOY, [], ['AGUA']), ['Insúmos'])
})

test('lista de espera: una sola fila por llegada, los que agendaron en su lugar y los que salieron al final', () => {
  const p = (id: string, status: string, x: Partial<WaitlistCliente> = {}): WaitlistCliente => ({ id, nombre: id, status, offered_time: null, offered_times: [], ...x })
  const o = { time: '5:00', slotKey: '2026-12-31T17:00', notifiedAt: mx('15:46') }
  const cola = colaDe([
    p('a', 'cancelled'), p('b', 'notified', { offered_times: [{ ...o, customerResponse: 'booked' }], agendo: true, status: 'booked' }), p('c', 'notified', { offered_times: [o] }),
    p('d', 'waiting', { offered_times: [{ ...o, customerResponse: 'wait_other' }] }), p('e', 'booked_other'), p('f', 'waiting'), p('g', 'expired'),
  ])
  assert.deepEqual(cola.map((x) => [x.x.id, x.turno, x.estado, x.texto]), [
    ['b', null, 'agendo', 'Tomó la cita de las 5:00\u00a0p.m.'], ['c', 1, 'espera', 'Avisado a las 3:46\u00a0p.m.'], ['d', 2, 'espera', 'Dejó pasar la hora de las 5:00\u00a0p.m.'],
    ['e', null, 'agendo', 'Ya agendó'], ['f', 3, 'espera', ''], ['a', null, 'fuera', 'Salió de la lista'], ['g', null, 'fuera', 'Venció'],
  ])
})

test('si alguien falta, su limpieza pasa a quien no tenía o a quien tiene menos', () => {
  const equipo = ['Ana', 'Beto', 'Caro']
  const lunes = [{ barber: 'Ana', tasks: ['barrer'] }, { barber: 'Beto', tasks: ['baño', 'trapear'] }]
  assert.deepEqual(cubrirLimpieza(lunes, equipo, equipo), lunes)
  assert.deepEqual(cubrirLimpieza(lunes, equipo, ['Beto', 'Caro']), [lunes[1], { barber: 'Caro', tasks: ['barrer'], por: 'Ana' }])
  assert.deepEqual(cubrirLimpieza(lunes, ['Ana', 'Beto'], ['Ana']), [{ barber: 'Ana', tasks: ['barrer', 'baño', 'trapear'], por: 'Beto' }])
  assert.deepEqual(lunes[0].tasks, ['barrer'])
  assert.deepEqual([['Ana'], ['Ana', 'Beto'], equipo].map(repartoLimpieza), ['Limpieza: Ana la hará completa.', 'Limpieza: Ana y Beto, los dos cada lunes y uno cada jueves.', 'Limpieza: se turnan Ana, Beto y Caro.'])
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
  assert.equal(textoFase(10, ['Ángel']), 'Fase 1, con Ángel')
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
  assert.equal(cuandoFue(meses[1].lista[0]), 'Lunes 30 de noviembre de 2026, 1:20\u00a0p.m.')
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

test('la silla dice cómo va la cita: por venir, en servicio, atendida o falta', () => {
  assert.deepEqual([sillaDe('proxima'), sillaDe('proxima', 'ocho-pm'), sillaDe('proxima', 'dos-horas')], ['silla_proxima', 'silla_proxima_amarilla', 'silla_proxima_verde'])
  assert.deepEqual([sillaDe('servicio', null, 10), sillaDe('servicio', 'ocho-pm', 10), sillaDe('servicio', 'dos-horas', 10), sillaDe('servicio', 'dos-horas', 71)], ['silla_ocupada', 'silla_amarilla', 'silla_verde', 'silla_duda'])
  assert.deepEqual([sillaDe('asistio', 'dos-horas'), sillaDe('falta', 'dos-horas'), sillaDe('sin-registrar')], ['silla_atendida', 'silla_roja', 'silla_duda'])
})

test('las fases se reparten entre quienes quedaron marcados para el resto del día', () => {
  assert.deepEqual(turnoDelDia('2026-12-30'), ['Ángel', 'David', 'Sebastián'])
  assert.deepEqual(turnoDelDia('2026-12-30', ['David', 'Ángel']), ['Ángel', 'David'])
  assert.deepEqual(turnoDelDia('2026-12-30', ['David']), ['David'])
  assert.deepEqual(turnoDelDia('2026-12-30', []), ['Ángel', 'David', 'Sebastián'])
  assert.equal(textoFase(40, turnoDelDia('2026-12-30', ['Ángel', 'David'])), 'Fase 2, con David')
})
