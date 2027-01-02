import test from 'node:test'
import assert from 'node:assert/strict'
import { ARTICULOS, existencia, polvosVendidos } from './inventario.js'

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
