import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACCIONES,
  actionAllowed,
  actionBlockedMessage,
  BotFallosError,
  buildSummary,
  normalizeCase,
  normalizeEvidence,
  normalizeRevision,
  toBool,
  validateCaseId,
  validateFilters,
  validateNote,
} from './bot-fallos.js'

const HOUR = 3_600_000
const NOW = Date.parse('2026-12-17T18:00:00Z')

test('cliente_pendiente se interpreta aunque el monitor lo guarde como texto', () => {
  assert.equal(toBool(true), true)
  assert.equal(toBool(false), false)
  assert.equal(toBool('true'), true)
  assert.equal(toBool('Esperaba confirmación de su cita'), true)
  for (const falsy of ['', 'false', 'No', '0', null, undefined, 0]) assert.equal(toBool(falsy), false)
})

test('solo se decide sobre casos nuevos o con una corrección fallida', () => {
  const todas = Object.values(ACCIONES)
  for (const accion of todas) {
    assert.equal(actionAllowed({ estado: 'nuevo', ia_estado: null }, accion), true)
    for (const ia of ['pruebas_fallaron', 'revertido', 'error']) {
      assert.equal(actionAllowed({ estado: 'enviado_ia', ia_estado: ia }, accion), true, `${accion}/${ia}`)
    }
    for (const ia of ['en_cola', 'trabajando', 'desplegado', null]) {
      assert.equal(actionAllowed({ estado: 'enviado_ia', ia_estado: ia }, accion), false, `${accion}/${ia}`)
    }
    for (const estado of ['descartado', 'resuelto_a_mano', 'arreglado', 'inventado']) {
      assert.equal(actionAllowed({ estado, ia_estado: 'error' }, accion), false, `${accion}/${estado}`)
    }
  }
  assert.equal(actionAllowed({ estado: 'nuevo' }, 'borrar_todo'), false)
  assert.match(actionBlockedMessage({ estado: 'enviado_ia', ia_estado: 'trabajando' }), /ya está corrigiendo/)
  assert.match(actionBlockedMessage({ estado: 'descartado' }), /descartado/)
})

test('valida filtros, id y nota antes de tocar la base', () => {
  assert.deepEqual(validateFilters({}), { estado: null, gravedad: null, limit: 50, offset: 0 })
  assert.deepEqual(validateFilters({ estado: 'nuevo', gravedad: 'ALTA', limit: '500', offset: '-3' }), { estado: 'nuevo', gravedad: 'alta', limit: 100, offset: 0 })
  assert.deepEqual(validateFilters({ estado: 'todos', gravedad: 'todas' }), { estado: null, gravedad: null, limit: 50, offset: 0 })
  assert.throws(() => validateFilters({ estado: 'x; DROP TABLE' }), (error) => error instanceof BotFallosError && error.status === 400)
  assert.throws(() => validateFilters({ gravedad: 'critica' }), BotFallosError)
  assert.equal(validateCaseId('42'), '42')
  assert.equal(validateCaseId('0b7e1f52-83aa-4d2e-9c3f-6f2a1c1d9e10'), '0b7e1f52-83aa-4d2e-9c3f-6f2a1c1d9e10')
  for (const bad of ['', '1; DROP', "1' OR '1'='1", '../x', undefined]) assert.throws(() => validateCaseId(bad), BotFallosError)
  assert.equal(validateNote(undefined), null)
  assert.equal(validateNote('   '), null)
  assert.equal(validateNote(' ya lo vimos '), 'ya lo vimos')
  assert.throws(() => validateNote('x'.repeat(501)), (error) => error.code === 'nota_larga')
  assert.throws(() => validateNote({ a: 1 }), (error) => error.code === 'nota_invalida')
})

test('la evidencia se limpia: autores válidos, texto acotado y JSON como texto', () => {
  const evidencia = normalizeEvidence([
    { id: 1, hora: '2026-12-17T10:00:00Z', de: 'cliente', texto: 'Hola' },
    { id: 2, hora: 'no es fecha', de: 'humano', texto: 'Te ayudo' },
    { id: 3, de: 'root', texto: 'x'.repeat(5000) },
    'texto suelto',
  ])
  assert.deepEqual(evidencia.map((item) => item.de), ['cliente', 'humano', 'sistema', 'sistema'])
  assert.equal(evidencia[1].hora, null)
  assert.equal(evidencia[2].texto.length, 4000)
  assert.equal(evidencia[3].texto, 'texto suelto')
  assert.deepEqual(normalizeEvidence('[{"id":"a","de":"bot","texto":"ok"}]'), [{ id: 'a', hora: null, de: 'bot', texto: 'ok' }])
  assert.deepEqual(normalizeEvidence('no json'), [])
  assert.deepEqual(normalizeEvidence(null), [])
  assert.equal(normalizeEvidence(Array.from({ length: 300 }, (_, index) => ({ id: index, de: 'bot', texto: 'x' }))).length, 200)
})

const baseRow = {
  id: 7, ocurrio_en: new Date('2026-12-17T09:00:00Z'), conversacion_id: 99, cliente_nombre: 'Cliente Prueba', cliente_telefono: '+5214431313805',
  origen: 'regla', tipo: 'no_entendio', gravedad: 'alta', resumen: 'El bot no entendió', pidio_cliente: 'Cambiar su cita', hizo_bot: 'Pidió repetir',
  causa_probable: 'Falta una regla', arreglo_propuesto: 'Agregar la regla', cliente_pendiente: true, evidencia: [], estado: 'nuevo',
  decidido_por: null, decidido_en: null, nota: null, ia_estado: null, ia_detalle: null, ia_actualizado_en: null, ia_commit_url: null, desplegado_en: null,
}

test('presenta un caso con acciones y avance de la IA en lenguaje claro', () => {
  const nuevo = normalizeCase(baseRow)
  assert.equal(nuevo.id, '7')
  assert.equal(nuevo.clientePendiente, true)
  assert.equal(nuevo.ocurrioEn, '2026-12-17T09:00:00.000Z')
  assert.deepEqual(nuevo.acciones, { descartar: true, resolver: true, corregir: true, reintento: false })
  assert.equal('evidencia' in nuevo, false)

  const enCola = normalizeCase({ ...baseRow, estado: 'enviado_ia', ia_estado: 'en_cola', ia_detalle: 'detalle del intento anterior' })
  assert.equal(enCola.ia.enCurso, true)
  assert.equal(enCola.ia.detalle, null)
  assert.deepEqual(enCola.acciones, { descartar: false, resolver: false, corregir: false, reintento: false })

  const fallo = normalizeCase({ ...baseRow, estado: 'enviado_ia', ia_estado: 'pruebas_fallaron', ia_detalle: '3 pruebas fallaron', ia_commit_url: 'https://example.com/c/1' })
  assert.match(fallo.ia.mensaje, /no pasó todas las pruebas/)
  assert.equal(fallo.ia.detalle, '3 pruebas fallaron')
  assert.equal(fallo.ia.commitUrl, null)
  assert.deepEqual(fallo.acciones, { descartar: true, resolver: true, corregir: true, reintento: true })

  const listo = normalizeCase({ ...baseRow, estado: 'arreglado', ia_estado: 'desplegado', ia_commit_url: 'https://example.com/c/1', desplegado_en: '2026-12-17T12:00:00Z' })
  assert.equal(listo.ia.commitUrl, 'https://example.com/c/1')
  assert.equal(listo.desplegadoEn, '2026-12-17T12:00:00.000Z')
  assert.equal(listo.acciones.corregir, false)

  // Un enlace que no sea https nunca llega a la pantalla.
  assert.equal(normalizeCase({ ...baseRow, estado: 'arreglado', ia_estado: 'desplegado', ia_commit_url: 'javascript:alert(1)' }).ia.commitUrl, null)

  const detalle = normalizeCase({ ...baseRow, evidencia: [{ id: 1, de: 'cliente', texto: 'Hola' }] }, { detail: true })
  assert.equal(detalle.pidioCliente, 'Cambiar su cita')
  assert.equal(detalle.conversacionId, '99')
  assert.equal(detalle.evidencia.length, 1)
})

test('la revisión se marca detenida si pasan más de 2 horas', () => {
  const fila = (horas) => ({ revisado_hasta: new Date(NOW - horas * HOUR), ultima_corrida: new Date(NOW - horas * HOUR), ultimo_resultado: { conversaciones: 12, casos_detectados: 3, casos_nuevos: 2, errores_ia: 0 } })
  assert.equal(normalizeRevision(fila(0.5), NOW).detenido, false)
  assert.equal(normalizeRevision(fila(2), NOW).detenido, false)
  assert.equal(normalizeRevision(fila(2.2), NOW).detenido, true)
  assert.equal(normalizeRevision(null, NOW).detenido, true)
  assert.equal(normalizeRevision({ ultima_corrida: null }, NOW).detenido, true)
  const revision = normalizeRevision(fila(1), NOW)
  assert.deepEqual([revision.conversaciones, revision.casosDetectados, revision.casosNuevos, revision.erroresIa], [12, 3, 2, 0])
  assert.equal(normalizeRevision({ ...fila(1), ultimo_resultado: '{"conversaciones":5,"errores_ia":["a","b"]}' }, NOW).erroresIa, 2)
  assert.equal(normalizeRevision({ ...fila(1), ultimo_resultado: 'roto' }, NOW).conversaciones, 0)
})

test('el resumen y el punto rojo cuentan casos nuevos graves o con cliente pendiente', () => {
  const abiertos = [
    { id: 1, estado: 'nuevo', gravedad: 'alta', cliente_pendiente: false, cliente_telefono: '+524431111111', ia_estado: null },
    { id: 2, estado: 'nuevo', gravedad: 'baja', cliente_pendiente: true, cliente_telefono: '+524432222222', ia_estado: null },
    { id: 3, estado: 'nuevo', gravedad: 'media', cliente_pendiente: false, cliente_telefono: '+524433333333', ia_estado: null },
    // Mismo cliente que el caso 2: cuenta como un solo cliente sin atender.
    { id: 4, estado: 'enviado_ia', gravedad: 'alta', cliente_pendiente: true, cliente_telefono: '524432222222', ia_estado: 'trabajando' },
    { id: 5, estado: 'enviado_ia', gravedad: 'alta', cliente_pendiente: false, cliente_telefono: '+524434444444', ia_estado: 'pruebas_fallaron' },
  ]
  const resumen = buildSummary(abiertos, { ultima_corrida: new Date(NOW - HOUR), ultimo_resultado: {} }, NOW)
  assert.deepEqual(
    [resumen.nuevos, resumen.nuevosGraves, resumen.clientesPendientes, resumen.enCorreccion, resumen.requierenAtencion, resumen.attention],
    [3, 1, 1, 1, 2, true],
  )
  const tranquilo = buildSummary([abiertos[2], abiertos[4]], null, NOW)
  assert.deepEqual([tranquilo.requierenAtencion, tranquilo.attention], [0, false])
  assert.equal(buildSummary([], null, NOW).revision.detenido, true)
})
