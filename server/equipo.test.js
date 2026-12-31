import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { EQUIPO_BASE, conPorcentaje, conservaDe, idsDelDia, nombreBarbero, ponerEquipo, quienesAtienden, revisarDatos } from './equipo.js'
import { calculateFinancialSummary, calculateRetardoForDate, getBarberKeepPercent, getBarbersForDate } from './payroll.js'
import { normalizeTicketParticipants } from './ticket-participants.js'

afterEach(() => ponerEquipo(null))
const luis = { id: 'Luis', nombre: 'Luis', telefono: '', gerente: false, fase: 4, periodos: [{ desde: '2026-12-30', hasta: null }], porcentajes: [{ desde: '2026-12-30', conserva: 50 }] }
const conBaja = (hasta) => EQUIPO_BASE.map((x) => (x.id === 'Ángel' ? { ...x, periodos: [{ desde: '2026-10-05', hasta }] } : x))
const corte = (participatingBarbers) => ({ id: 'a', items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0, participatingBarbers })
const pago = (fecha, quienes) => calculateFinancialSummary({ [fecha]: { tickets: [corte(quienes)] } }, [], fecha, fecha).barbers

test('sin cambios, el equipo y las comisiones son los de siempre', () => {
  assert.deepEqual(getBarbersForDate('2026-10-04'), ['Sebastián', 'José', 'David'])
  assert.deepEqual(getBarbersForDate('2026-10-05'), ['Sebastián', 'David', 'Ángel'])
  assert.equal(getBarberKeepPercent('Sebastián', '2026-11-30'), 80)
  assert.equal(getBarberKeepPercent('Sebastián', '2026-12-01'), 60)
})

test('una baja quita al barbero al día siguiente y no toca lo que ya ganó', () => {
  const antes = pago('2026-12-20')
  ponerEquipo(conBaja('2026-12-29'))
  assert.deepEqual(pago('2026-12-20'), antes)
  assert.deepEqual(idsDelDia('2026-12-29'), ['Sebastián', 'David', 'Ángel'])
  assert.deepEqual(idsDelDia('2026-12-30'), ['Sebastián', 'David'])
  assert.equal(pago('2026-12-30').David.netEarnings, 54)
  assert.equal(normalizeTicketParticipants(undefined, '2026-12-30', true).barbers.length, 2)
  assert.match(normalizeTicketParticipants(['Ángel'], '2026-12-30', true).error, /no es válida/)
  assert.equal(calculateRetardoForDate('Ángel', '09:20', '2026-12-30', new Date('2026-12-30T18:00:00Z')).ok, false)
})

test('quien se va a media jornada cobra lo que hizo, pero no entra en nada nuevo', () => {
  ponerEquipo(EQUIPO_BASE.map((x) => (x.id === 'Ángel' ? { ...x, periodos: [{ desde: '2026-10-05', hasta: '2026-12-30', ya: true }] } : x)))
  assert.deepEqual(idsDelDia('2026-12-30'), ['Sebastián', 'David', 'Ángel'])
  assert.deepEqual(quienesAtienden('2026-12-30'), ['Sebastián', 'David'])
  assert.deepEqual(quienesAtienden('2026-12-29'), ['Sebastián', 'David', 'Ángel'])
  assert.deepEqual(quienesAtienden('2026-12-31'), ['Sebastián', 'David'])
  assert.equal(pago('2026-12-30', ['Ángel']).Ángel.netEarnings, 108)
  assert.deepEqual(normalizeTicketParticipants(undefined, '2026-12-30', true).barbers, ['Sebastián', 'David'])
  assert.deepEqual(normalizeTicketParticipants(['Ángel', 'David'], '2026-12-30', true), { barbers: ['David', 'Ángel'], error: '' })
})

test('una baja programada no cambia nada hasta ese día', () => {
  ponerEquipo(conBaja('2027-01-15'))
  assert.deepEqual(['2026-12-30', '2027-01-15', '2027-01-16'].map((x) => quienesAtienden(x).length), [3, 3, 2])
})

test('un barbero nuevo cuenta desde su primer día, con su porcentaje', () => {
  ponerEquipo([...EQUIPO_BASE, luis])
  assert.deepEqual(idsDelDia('2026-12-29'), ['Sebastián', 'David', 'Ángel'])
  assert.deepEqual(idsDelDia('2026-12-30'), ['Sebastián', 'David', 'Ángel', 'Luis'])
  assert.equal(pago('2026-12-30', ['Luis']).Luis.netEarnings, 90)
  assert.equal(calculateRetardoForDate('Luis', '09:20', '2026-12-30', new Date('2026-12-30T18:00:00Z')).deductionAmount, 100)
})

test('quien regresa tiene dos periodos y no cuenta en los días que faltó', () => {
  ponerEquipo(EQUIPO_BASE.map((x) => (x.id === 'David' ? { ...x, periodos: [{ desde: '2026-10-05', hasta: '2026-12-10' }, { desde: '2026-12-20', hasta: null }] } : x)))
  assert.deepEqual(['2026-12-10', '2026-12-11', '2026-12-19', '2026-12-20'].map((x) => idsDelDia(x).includes('David')), [true, false, false, true])
})

test('cambiar el porcentaje cuenta desde hoy; el nombre se edita sin perder el historial', () => {
  const porcentajes = conPorcentaje(EQUIPO_BASE[1].porcentajes, 65, '2026-12-30')
  ponerEquipo(EQUIPO_BASE.map((x) => (x.id === 'David' ? { ...x, nombre: 'David Ruiz', porcentajes } : x)))
  assert.deepEqual([conservaDe('David', '2026-12-29'), conservaDe('David', '2026-12-30'), conservaDe('David')], [60, 65, 65])
  assert.equal(nombreBarbero('David'), 'David Ruiz')
  // Corregirlo dos veces el mismo día no deja renglones de más; volver al anterior lo deja como estaba.
  assert.deepEqual(conPorcentaje(porcentajes, 70, '2026-12-30').length, 2)
  assert.deepEqual(conPorcentaje(porcentajes, 60, '2026-12-30'), EQUIPO_BASE[1].porcentajes)
})

test('los datos se revisan antes de guardar', () => {
  assert.throws(() => revisarDatos({ nombre: ' ' }, EQUIPO_BASE), /nombre/)
  assert.throws(() => revisarDatos({ nombre: 'angel' }, EQUIPO_BASE), /Ya hay un barbero/)
  assert.throws(() => revisarDatos({ telefono: '443' }, EQUIPO_BASE, EQUIPO_BASE[0]), /10 números/)
  assert.throws(() => revisarDatos({ conserva: 130 }, EQUIPO_BASE, EQUIPO_BASE[0]), /0 a 100/)
  assert.deepEqual(revisarDatos({ nombre: '  José   Luis ', telefono: '+52 1 443 000 1111', gerente: true }, EQUIPO_BASE), { nombre: 'José Luis', telefono: '4430001111', pais: '', gerente: true })
  assert.deepEqual(revisarDatos({ telefono: '+52 443 000 1111', pais: 'MX' }, EQUIPO_BASE, EQUIPO_BASE[0]), { telefono: '524430001111', pais: 'MX' })
  assert.deepEqual(revisarDatos({ telefono: '34600000200', pais: 'ES' }, EQUIPO_BASE, EQUIPO_BASE[0]), { telefono: '34600000200', pais: 'ES' })
  assert.deepEqual(revisarDatos({ telefono: '', pais: 'US' }, EQUIPO_BASE, EQUIPO_BASE[0]), { telefono: '', pais: '' })
  assert.throws(() => revisarDatos({ telefono: '52443', pais: 'MX' }, EQUIPO_BASE, EQUIPO_BASE[0]), /teléfono/)
  assert.throws(() => revisarDatos({ telefono: '524430001111', pais: 'mx' }, EQUIPO_BASE, EQUIPO_BASE[0]), /país/)
})
