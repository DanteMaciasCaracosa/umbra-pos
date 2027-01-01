import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acomodarLimpieza,
  agregarGasto, cerrarDia, corregirGasto, diasPorCerrar, eliminarGasto, huella, reabrirDia, rescatarEstadoViejo,
} from './caja.js'
import { sanitizeManagerText } from './sanitize-output.js'

const F = '2027-01-12'
const gasto = (id, amount, description = 'Papel') => ({ id, amount, description, timestamp: '2027-01-12T18:00:00.000Z' })
const corte = { id: 't1', items: [{ serviceId: 'corte', quantity: 1 }], products: [], tip: 0.1 }
const estado = (...expenses) => ({ [F]: { date: F, tickets: [corte], expenses, isClosed: false } })

test('el mismo gasto mandado dos veces se guarda una sola vez', () => {
  const alta = agregarGasto(estado(), F, gasto('a', 91.75))
  assert.equal(alta.record.expenses.length, 1)
  const otra = agregarGasto({ [F]: alta.record }, F, gasto('a', 91.75))
  assert.equal(otra.record, undefined)
  assert.equal(otra.gasto.amount, 91.75)
  assert.equal(agregarGasto({ [F]: alta.record }, F, gasto('a', 80)).status, 409)
})

test('no acepta montos inválidos', () => {
  for (const amount of [0, -5, NaN, Infinity, '', null, undefined, true, 'abc', 0.001, 5_000_000]) {
    assert.equal(agregarGasto(estado(), F, gasto('a', amount)).status, 400, String(amount))
  }
})

test('corregir y eliminar solo tocan ese gasto', () => {
  const state = estado(gasto('a', 10), gasto('b', 20))
  assert.deepEqual(corregirGasto(state, F, 'b', { amount: 25.5, description: 'Luz' }).record.expenses.map((g) => g.amount), [10, 25.5])
  assert.deepEqual(eliminarGasto(state, F, 'a').record.expenses.map((g) => g.id), ['b'])
  assert.equal(corregirGasto(state, F, 'z', { amount: 1, description: 'x' }).status, 404)
  assert.deepEqual(eliminarGasto(state, F, 'z'), {})
})

test('el cierre sin monto cuenta lo vendido y el descuadre queda en centavos exactos', () => {
  const exacto = cerrarDia(estado(), F, null).record
  assert.deepEqual([exacto.closingCash, exacto.discrepancy, exacto.isClosed], [180.1, 0, true])
  assert.equal(cerrarDia(estado(), F, 200.3).record.discrepancy, 20.2)
  assert.equal(cerrarDia(estado(), F, 0).record.discrepancy, -180.1)
  assert.equal(cerrarDia(estado(), F, -1).status, 400)
})

test('un día reabierto se queda abierto unas horas y después se cierra solo', () => {
  const ahora = Date.parse('2027-01-14T16:00:00Z')
  const { record } = reabrirDia({ [F]: cerrarDia(estado(), F, 100).record }, F, ahora)
  assert.equal(record.closingCash, undefined)
  assert.deepEqual(diasPorCerrar({ [F]: record }, '2027-01-14', ahora + 3600_000), [])
  assert.deepEqual(diasPorCerrar({ [F]: record }, '2027-01-15', ahora + 13 * 3600_000), [F])
  assert.deepEqual(diasPorCerrar(estado(), F, ahora), [])
})

test('una pantalla con la versión anterior aporta lo nuevo y nunca borra ni pisa lo guardado', () => {
  const state = estado(gasto('a', 10), gasto('b', 20))
  const vieja = { [F]: { ...state[F], tickets: [], expenses: [gasto('a', 999), gasto('c', 30), gasto('d', 5)] } }
  const { dias, recargar } = rescatarEstadoViejo(state, vieja, { admin: true, eliminados: new Set(['d']), hoy: F })
  assert.equal(recargar, true)
  assert.deepEqual(dias[F].expenses.map((g) => [g.id, g.amount]), [['a', 10], ['b', 20], ['c', 30]])
  assert.equal(dias[F].tickets.length, 1)
  assert.deepEqual(rescatarEstadoViejo(state, structuredClone(state), { admin: true, hoy: F }), { dias: {}, movimientos: [], recargar: false })
  assert.deepEqual(rescatarEstadoViejo(state, vieja, { admin: false, hoy: F }).dias, {})
})

test('las huellas no parecen teléfonos para el filtro del gerente', () => {
  for (let i = 0; i < 300; i++) { const marca = huella({ i }); assert.equal(sanitizeManagerText(marca), marca) }
})

test('la limpieza solo se acomoda cuando alguien lo pide, y se puede deshacer', () => {
  const dia = { '2026-12-31': { tickets: [], expenses: [], isClosed: false, barberSelectionDefault: ['Ángel'] } }
  const puesta = acomodarLimpieza(dia, '2026-12-31', true)
  assert.equal(puesta.record.limpiezaAcomodada, true)
  assert.deepEqual(puesta.record.barberSelectionDefault, ['Ángel'])
  assert.deepEqual(acomodarLimpieza({ '2026-12-31': puesta.record }, '2026-12-31', true), {})
  assert.equal('limpiezaAcomodada' in acomodarLimpieza({ '2026-12-31': puesta.record }, '2026-12-31', false).record, false)
  assert.equal(acomodarLimpieza(dia, '2026-12-31', 'sí').status, 400)
})
