import assert from 'node:assert/strict'
import test from 'node:test'
import { mideLoQueFalta } from './pantalla'

test('pantalla corta: solo cuando falta el alto de la barra de la hora', () => {
  assert.equal(mideLoQueFalta(797, 390, 844), true)
  assert.equal(mideLoQueFalta(812, 402, 874), true)
  assert.equal(mideLoQueFalta(844, 390, 844), false)
  assert.equal(mideLoQueFalta(500, 390, 844), false) // teclado abierto
  assert.equal(mideLoQueFalta(390, 797, 844), false) // acostado
})
