import test from 'node:test'
import assert from 'node:assert/strict'
import { createAgendaService } from './agenda.js'

const AHORA = Date.parse('2026-12-30T15:00:00-06:00')
const EVENTOS = [
  { id: 'a', titulo: 'Cliente Uno', inicio: '2026-12-30T09:00:00-06:00', fin: '2026-12-30T09:20:00-06:00', diaCompleto: false, colorId: '10' },
  { id: 'b', titulo: 'Apartado 443 000 1234 Beto', inicio: '2026-12-30T10:00:00-06:00', fin: '2026-12-30T10:20:00-06:00', diaCompleto: false, colorId: '' },
]
const pool = { query: async () => ({ rows: [{ id: '7', ev: 'a' }] }) }
const servicio = (respuesta = { ok: true, colorBase: '#000000', eventos: EVENTOS }, extra = {}) => {
  const llamadas = []
  const s = createAgendaService({
    url: 'http://n8n.lab/webhook/pos-agenda', token: 'x', clientesPool: pool, ahora: () => AHORA, logger: { error() {} },
    fetch: async (u, i) => { llamadas.push(JSON.parse(i.body)); return new Response(JSON.stringify(respuesta), { status: respuesta.ok ? 200 : 500 }) }, ...extra,
  })
  return { s, llamadas }
}

test('el administrador ve el color de cada cita y el título de lo que no es cita', async () => {
  const { s, llamadas } = servicio()
  const r = await s.dia('admin', '2026-12-30')
  assert.equal(r.calendario, true)
  assert.equal(r.colorBase, '#000000')
  assert.deepEqual(r.eventos.map((e) => [e.citaId, e.colorId, e.titulo]), [[7, '10', ''], [null, '', 'Apartado 443 000 1234 Beto']])
  await s.dia('admin', '2026-12-30')
  assert.equal(llamadas.length, 1)
})

test('al gerente no le llegan confirmaciones ni teléfonos, y solo ve de hoy a siete días', async () => {
  const { s } = servicio()
  const r = await s.dia('gerente', '2026-12-30')
  assert.deepEqual(r.eventos.map((e) => [e.colorId, e.titulo]), [['', ''], ['', 'Apartado Beto']])
  await assert.rejects(s.dia('gerente', '2026-12-29'), { status: 403 })
  await assert.rejects(s.dia('gerente', '2027-01-07'), { status: 403 })
})

test('si el calendario no responde se dice, sin inventar huecos', async () => {
  const { s } = servicio({ ok: false })
  assert.deepEqual(await s.dia('admin', '2026-12-30'), { calendario: false, colorBase: '', eventos: [] })
  await assert.rejects(s.dia('admin', 'ayer'), { status: 400 })
})
