import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDateMexico, formatTimeMexico } from './fechas.ts'

test('una fecha válida se muestra en hora de México', () => {
  assert.match(formatTimeMexico('2026-12-19T01:00:00.000Z'), /^7:00/)
  assert.match(formatDateMexico('2026-12-19T01:00:00.000Z'), /viernes.*18 de diciembre de 2026/)
})

test('un dato roto nunca se muestra como «Invalid Date»', () => {
  for (const malo of [{}, null, undefined, '', 'no-es-fecha', Number.NaN]) {
    assert.equal(formatTimeMexico(malo), 'Sin hora')
    assert.equal(formatDateMexico(malo), 'Fecha no disponible')
  }
})
