import test from 'node:test'
import assert from 'node:assert/strict'
import { clienteSinAtender, estadoBadge, evidenciaAutor, haceTiempo, iaPasos, revisionAviso, revisionTexto } from './botFallos.ts'
import type { BotFalloItem, BotFallosRevision } from '../types/index.ts'

const NOW = Date.parse('2026-12-17T18:00:00Z')

const caso = (estado: BotFalloItem['estado'], ia: BotFalloItem['ia']['estado'] = null): Pick<BotFalloItem, 'estado' | 'ia'> => ({
  estado,
  ia: { estado: ia, enCurso: ia === 'en_cola' || ia === 'trabajando', mensaje: null, detalle: null, actualizadoEn: null, commitUrl: null },
})

test('la etiqueta del caso sigue el avance de la IA cuando lo tiene', () => {
  assert.deepEqual(estadoBadge(caso('nuevo')), { label: 'Nuevo', tono: 'rojo' })
  assert.deepEqual(estadoBadge(caso('enviado_ia', 'en_cola')), { label: 'En cola', tono: 'oscuro' })
  assert.deepEqual(estadoBadge(caso('enviado_ia', 'pruebas_fallaron')), { label: 'Pruebas fallaron', tono: 'rojo' })
  assert.deepEqual(estadoBadge(caso('enviado_ia', 'revertido')), { label: 'Revertido', tono: 'ambar' })
  assert.deepEqual(estadoBadge(caso('enviado_ia')), { label: 'En corrección', tono: 'oscuro' })
  assert.deepEqual(estadoBadge(caso('enviado_ia', 'desplegado')), { label: 'Desplegado', tono: 'verde' })
  assert.deepEqual(estadoBadge(caso('arreglado', 'desplegado')), { label: 'Arreglado', tono: 'verde' })
  assert.deepEqual(estadoBadge(caso('descartado')), { label: 'Descartado', tono: 'gris' })
})

test('los pasos de la corrección marcan dónde va y dónde falló', () => {
  const estados = (c: ReturnType<typeof caso>) => iaPasos(c).map((paso) => paso.estado)
  assert.deepEqual(estados(caso('nuevo')), [])
  assert.deepEqual(estados(caso('enviado_ia', 'en_cola')), ['actual', 'pendiente', 'pendiente', 'pendiente'])
  assert.deepEqual(estados(caso('enviado_ia', 'trabajando')), ['hecho', 'actual', 'pendiente', 'pendiente'])
  assert.deepEqual(estados(caso('enviado_ia', 'pruebas_fallaron')), ['hecho', 'hecho', 'fallo', 'pendiente'])
  assert.deepEqual(estados(caso('enviado_ia', 'revertido')), ['hecho', 'hecho', 'hecho', 'fallo'])
  assert.deepEqual(estados(caso('enviado_ia', 'error')), ['hecho', 'fallo', 'pendiente', 'pendiente'])
  assert.deepEqual(estados(caso('enviado_ia', 'desplegado')), ['hecho', 'hecho', 'hecho', 'hecho'])
  assert.deepEqual(estados(caso('arreglado', 'desplegado')), ['hecho', 'hecho', 'hecho', 'hecho'])
})

test('el tiempo relativo y el aviso del monitor se escriben en español claro', () => {
  assert.equal(haceTiempo(new Date(NOW - 20_000).toISOString(), NOW), 'hace un momento')
  assert.equal(haceTiempo(new Date(NOW - 25 * 60_000).toISOString(), NOW), 'hace 25 min')
  assert.equal(haceTiempo(new Date(NOW - 3 * 3_600_000).toISOString(), NOW), 'hace 3 h')
  assert.equal(haceTiempo(new Date(NOW - 24 * 3_600_000).toISOString(), NOW), 'hace 1 día')
  assert.equal(haceTiempo(new Date(NOW - 72 * 3_600_000).toISOString(), NOW), 'hace 3 días')
  assert.equal(haceTiempo(null, NOW), '')

  const revision = (horas: number, detenido: boolean): BotFallosRevision => ({
    revisadoHasta: null, ultimaCorrida: new Date(NOW - horas * 3_600_000).toISOString(), conversaciones: 18,
    casosDetectados: 2, casosNuevos: 1, erroresIa: 0, detenido, horasSinCorrer: horas,
  })
  assert.equal(revisionTexto(revision(0.5, false), NOW), 'Última revisión hace 30 min · 18 conversaciones revisadas')
  assert.equal(revisionAviso(revision(0.5, false), NOW), null)
  assert.match(revisionAviso(revision(3, true), NOW) || '', /hace 3 h\. El monitor podría estar detenido/)
  assert.match(revisionAviso({ ...revision(0, true), ultimaCorrida: null }, NOW) || '', /ninguna revisión/)
  assert.match(revisionTexto(null, NOW), /Todavía no hay/)
})

test('«cliente sin atender» solo aplica a casos abiertos', () => {
  assert.equal(clienteSinAtender({ estado: 'nuevo', clientePendiente: true }), true)
  assert.equal(clienteSinAtender({ estado: 'enviado_ia', clientePendiente: true }), true)
  for (const estado of ['arreglado', 'descartado', 'resuelto_a_mano'] as const) {
    assert.equal(clienteSinAtender({ estado, clientePendiente: true }), false)
  }
  assert.equal(clienteSinAtender({ estado: 'nuevo', clientePendiente: false }), false)
})

test('los autores de la evidencia usan los mismos nombres que el chat', () => {
  assert.deepEqual(['cliente', 'bot', 'humano', 'sistema'].map((de) => evidenciaAutor(de as 'cliente')), ['Cliente', 'Bot', 'Equipo', 'Sistema'])
})
