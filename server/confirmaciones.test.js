import test from 'node:test'
import assert from 'node:assert/strict'
import { createConfirmacionesService } from './confirmaciones.js'

const INICIO = '2026-12-31T17:20:00.000Z'
const servicio = (rows = [], citas = []) => {
  const guardado = []
  return {
    guardado,
    s: createConfirmacionesService({
      logger: { error() {} },
      clientesPool: { query: async () => ({ rows: citas }) },
      pool: { query: async (sql, params) => { if (/INSERT/.test(sql)) { guardado.push(params); return { rows: [] } } if (rows === 'falla') throw new Error('sin base'); return { rows } } },
    }),
  }
}
const cita = (id, estado, inicio = INICIO) => ({ id: String(id), inicio, estado_recordatorio: estado })

test('cada cita dice qué aviso confirmó', async () => {
  const r = await servicio().s.de([cita(1, 'confirmada_8hrs_antes'), cita(2, 'confirmada_1hr_antes'), cita(3, 'notificado_8pm'), cita(4, 'pendiente'), cita(5, null)])
  assert.deepEqual([...r], [['1', 'ocho-pm'], ['2', 'dos-horas'], ['3', null], ['4', null], ['5', null]])
})

test('no se pierde la confirmación de las 8 cuando sale el segundo aviso ni al terminar la visita', async () => {
  const { s } = servicio([
    { id: '1', inicio: new Date(INICIO), ocho_pm: new Date(), dos_horas: null },
    { id: '2', inicio: new Date(INICIO), ocho_pm: new Date(), dos_horas: new Date() },
    { id: '3', inicio: new Date('2026-12-31T20:00:00Z'), ocho_pm: new Date(), dos_horas: null },
  ])
  const r = await s.de([cita(1, 'notificado_1hr_antes'), cita(2, 'apagado'), cita(3, 'notificado_1hr_antes')])
  assert.deepEqual([...r.values()], ['ocho-pm', 'dos-horas', null], 'la 3 cambió de hora: lo confirmado era otra')
})

test('si no se pueden leer las anotaciones, vale lo que dice la cita', async () => {
  const r = await servicio('falla').s.de([cita(1, 'confirmada_1hr_antes'), cita(2, 'apagado')])
  assert.deepEqual([...r.values()], ['dos-horas', null])
})

test('anota las confirmadas y no escribe si no hay', async () => {
  const a = servicio([], [cita(1, 'confirmada_8hrs_antes'), cita(2, 'confirmada_1hr_antes')])
  assert.equal(await a.s.anota(), 2)
  assert.deepEqual(a.guardado[0], [['1', '2'], [INICIO, INICIO], [false, true]])
  const b = servicio()
  assert.equal(await b.s.anota(), 0)
  assert.equal(b.guardado.length, 0)
})
