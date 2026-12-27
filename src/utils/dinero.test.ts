import assert from 'node:assert/strict'
import test from 'node:test'
import { montoATexto, montoTecleado, teclearMonto } from './formatting.ts'

const teclea = (teclas: string) => {
  let texto = ''
  for (const tecla of teclas) texto = teclearMonto(tecla === '⌫' ? texto.slice(0, -1) : texto + tecla)
  return [texto, montoTecleado(texto)]
}

test('lo que se teclea es lo que se guarda', () => {
  assert.deepEqual(teclea('12500'), ['12,500', 12500])
  assert.deepEqual(teclea('12.50'), ['12.50', 12.5])
  assert.deepEqual(teclea('12,50'), ['12.50', 12.5])
  assert.deepEqual(teclea('1250⌫'), ['125', 125])
  assert.deepEqual(teclea('0.05'), ['0.05', 0.05])
  assert.deepEqual(teclea('5⌫'), ['', null])
  assert.deepEqual(teclea('99999.999'), ['99,999.99', 99999.99])
})

test('pegar una cantidad y volver a abrir lo guardado conserva el valor', () => {
  assert.equal(montoTecleado(teclearMonto('$1,250.50 MXN', true)), 1250.5)
  assert.equal(montoTecleado(teclearMonto('1,50', true)), 1.5)
  assert.equal(montoATexto(12345.6), '12,345.6')
  assert.equal(montoATexto(0), '')
})
