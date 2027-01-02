import test from 'node:test'
import assert from 'node:assert/strict'
import { ARTICULOS, correoPocas, createInventarioService, existencia, porAcabarse, polvosVendidos } from './inventario.js'

const mov = (tipo, cantidad, hora, extra = {}) => ({ item: 'polvo', destino: 'venta', tipo, cantidad, creado_at: `2026-12-30T${hora}:00.000Z`, anulado_at: null, ...extra })
const venta = (cantidad, hora) => ({ timestamp: `2026-12-30T${hora}:00.000Z`, products: [{ id: 'polvo', quantity: cantidad }] })

test('el inventario trae los once productos y solo el polvo tiene apartado de venta', () => {
  assert.equal(ARTICULOS.length, 11)
  assert.deepEqual(ARTICULOS.filter((x) => x.destinos.includes('venta')).map((x) => x.id), ['polvo'])
  assert.deepEqual(ARTICULOS.filter((x) => x.grupo === 'limpieza').map((x) => x.id), ['papel_higienico', 'jabon_manos', 'limpiador_pisos', 'cloro', 'jabon_polvo'])
})

test('sin conteo no hay existencia, y las compras o consumos anteriores no cuentan', () => {
  assert.equal(existencia([], 'polvo', 'venta', {}).cantidad, null)
  assert.equal(existencia([mov('entrada', 5, '10:00')], 'polvo', 'venta', {}).cantidad, null)
})

test('el polvo en venta resta solo lo vendido después del conteo; el de la barbería no', () => {
  const state = { '2026-12-30': { tickets: [venta(2, '09:00'), venta(3, '12:00')] } }
  const movimientos = [mov('conteo', 10, '10:00'), mov('entrada', 4, '11:00'), mov('conteo', 6, '10:00', { destino: 'uso' }), mov('consumo', 2, '11:00', { destino: 'uso' })]
  assert.equal(polvosVendidos(state, '2026-12-30T10:00:00.000Z'), 3)
  assert.equal(existencia(movimientos, 'polvo', 'venta', state).cantidad, 11)
  assert.equal(existencia(movimientos, 'polvo', 'uso', state).cantidad, 4)
  // Si la venta se borra, la pieza regresa sola.
  assert.equal(existencia(movimientos, 'polvo', 'venta', { '2026-12-30': { tickets: [] } }).cantidad, 14)
})

test('un movimiento anulado deja de contar', () => {
  const movimientos = [mov('conteo', 10, '10:00'), mov('entrada', 4, '11:00', { anulado_at: '2026-12-30T11:05:00.000Z' })]
  assert.equal(existencia(movimientos, 'polvo', 'venta', {}).cantidad, 10)
})

test('por acabarse: llega al mínimo puesto; sin mínimo, solo al acabarse', () => {
  assert.equal(porAcabarse(null, 3), false)
  assert.equal(porAcabarse(3, 3), true)
  assert.equal(porAcabarse(4, 3), false)
  assert.equal(porAcabarse(1), false)
  assert.equal(porAcabarse(0), true)
})

/** Base de mentiras con lo que usa la revisión. */
function base(movimientos, minimos) {
  return {
    minimos,
    async query(sql, p = []) {
      const ficha = () => minimos.find((x) => x.item === p[0] && x.destino === p[1])
      if (/CREATE TABLE/.test(sql)) return { rows: [] }
      if (/FROM pos_inventario_movimientos/.test(sql)) return { rows: movimientos }
      if (/FROM pos_state/.test(sql)) return { rows: [{ data: {} }] }
      if (/^SELECT item, destino, minimo/.test(sql)) return { rows: minimos.map((x) => ({ ...x })) }
      if (/SET avisado_at=NULL/.test(sql)) { ficha().avisado_at = null; return { rows: [] } }
      if (/^INSERT INTO pos_inventario_minimos AS m/.test(sql)) {
        const x = ficha()
        if (x?.avisado_at) return { rows: [] }
        if (x) x.avisado_at = p[2]
        else minimos.push({ item: p[0], destino: p[1], minimo: 0, avisado_at: p[2] })
        return { rows: [{ item: p[0] }] }
      }
      throw new Error(`consulta no prevista: ${sql}`)
    },
  }
}
const cloro = (tipo, cantidad, hora) => mov(tipo, cantidad, hora, { item: 'cloro', destino: 'uso' })

test('manda un solo correo al bajar del mínimo y vuelve a avisar después de surtir', async () => {
  const movimientos = [cloro('conteo', 5, '10:00')]
  const db = base(movimientos, [{ item: 'cloro', destino: 'uso', minimo: 2, avisado_at: null }])
  const correos = []
  const inventario = createInventarioService({ pool: db, enviar: async (x) => correos.push(x) })
  await inventario.revisar()
  assert.equal(correos.length, 0)
  movimientos.push(cloro('consumo', 3, '11:00'))
  await inventario.revisar()
  await inventario.revisar()
  assert.equal(correos.length, 1)
  assert.match(correos[0].asunto, /Quedan 2: Cloro/)
  movimientos.push(cloro('entrada', 6, '12:00'))
  await inventario.revisar()
  movimientos.push(cloro('consumo', 8, '13:00'))
  await inventario.revisar()
  assert.equal(correos.length, 2)
  assert.match(correos[1].asunto, /Se acabó: Cloro/)
})

test('si el correo no sale, se intenta otra vez', async () => {
  const db = base([cloro('conteo', 0, '10:00')], [])
  let falla = true
  const correos = []
  const inventario = createInventarioService({ pool: db, enviar: async (x) => { if (falla) throw new Error('sin red'); correos.push(x) } })
  await assert.rejects(inventario.revisar(), /sin red/)
  falla = false
  await inventario.revisar()
  assert.equal(correos.length, 1)
})

test('el correo junta varios productos y no deja pasar HTML', () => {
  const { asunto, html } = correoPocas([{ nombre: 'Cloro', quedan: 1 }, { nombre: '<b>x</b>', apartado: 'para venta', quedan: 0 }])
  assert.equal(asunto, '📦 2 productos por acabarse')
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt; (para venta)') && html.includes('Queda 1') && html.includes('Se acabó'))
})

test('si se anula el conteo, el siguiente que diga que se acabó vuelve a avisar', async () => {
  const movimientos = [cloro('conteo', 0, '10:00')]
  const db = base(movimientos, [])
  const correos = []
  const inventario = createInventarioService({ pool: db, enviar: async (x) => correos.push(x) })
  await inventario.revisar()
  movimientos[0].anulado_at = '2026-12-30T10:05:00.000Z'
  await inventario.revisar()
  movimientos.push(cloro('conteo', 0, '11:00'))
  await inventario.revisar()
  assert.equal(correos.length, 2)
})

test('solo el administrador borra un movimiento, y el borrado no se ve ni cuenta', async () => {
  const movimientos = [cloro('conteo', 5, '10:00'), cloro('consumo', 2, '11:00')]
  const db = base(movimientos, [])
  const inventario = createInventarioService({ pool: db })
  assert.equal((await inventario.borrar('gerente', 2)).status, 403)
  movimientos[1].borrado_at = movimientos[1].anulado_at = '2026-12-30T11:05:00.000Z'
  const { articulos, movimientos: vistos } = await inventario.listar('admin')
  assert.equal(articulos.find((x) => x.id === 'cloro').existencias[0].cantidad, 5)
  assert.equal(vistos.length, 1)
})
