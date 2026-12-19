import test from 'node:test'
import assert from 'node:assert/strict'
import { BotFallosError } from './bot-fallos.js'
import { BOT_FALLOS_SCHEMA_SQL, createBotFallosService } from './bot-fallos-service.js'

const NOW = Date.parse('2026-12-17T18:00:00Z')

const caso = (overrides = {}) => ({
  id: '7', ocurrio_en: new Date('2026-12-17T09:00:00Z'), conversacion_id: '99', cliente_nombre: 'Cliente Prueba', cliente_telefono: '+5214431313805',
  origen: 'regla', tipo: 'no_entendio', gravedad: 'alta', resumen: 'El bot no entendió', pidio_cliente: 'Cambiar su cita', hizo_bot: 'Pidió repetir',
  causa_probable: 'Falta una regla', arreglo_propuesto: 'Agregar la regla', cliente_pendiente: true, evidencia: [{ id: 1, de: 'cliente', texto: 'Hola' }],
  estado: 'nuevo', decidido_por: null, decidido_en: null, nota: null, ia_estado: null, ia_detalle: null, ia_actualizado_en: null, ia_commit_url: null, desplegado_en: null,
  ...overrides,
})

// Base de clientes simulada: aplica el WHERE de los UPDATE igual que Postgres
// (de forma atómica), para probar que no se acepta dos veces el mismo caso.
function fakeClientesPool(rows, { revision = null, throwOn = null } = {}) {
  const queries = []
  return {
    rows,
    queries,
    async query(sql, params = []) {
      queries.push({ sql, params })
      await Promise.resolve()
      if (throwOn && throwOn.test(sql)) throw Object.assign(new Error('falló para +5214431313805 Hola'), { code: '57014' })
      if (/FROM bot_revision_estado/.test(sql)) return { rows: revision ? [revision] : [] }
      if (/^\s*UPDATE bot_fallos_casos/.test(sql)) {
        const row = rows.find((candidate) => String(candidate.id) === params[0])
        const decidible = row && (row.estado === 'nuevo' || (row.estado === 'enviado_ia' && params[1].includes(row.ia_estado)))
        if (!decidible) return { rows: [] }
        if (/ia_estado = 'en_cola'/.test(sql)) {
          Object.assign(row, { estado: 'enviado_ia', ia_estado: 'en_cola', ia_actualizado_en: new Date(NOW), decidido_por: params[2], decidido_en: new Date(NOW) })
        } else {
          Object.assign(row, { estado: params[3], decidido_por: params[2], decidido_en: new Date(NOW), nota: params[4] ?? row.nota })
        }
        return { rows: [{ ...row }] }
      }
      if (/WHERE estado IN \('nuevo','enviado_ia'\)/.test(sql)) {
        return { rows: rows.filter((row) => ['nuevo', 'enviado_ia'].includes(row.estado)).map((row) => ({ ...row })) }
      }
      if (/WHERE id::text = \$1/.test(sql)) {
        const row = rows.find((candidate) => String(candidate.id) === params[0])
        return { rows: row ? [{ ...row }] : [] }
      }
      if (/\$1::text IS NULL OR estado/.test(sql)) {
        const [estado, gravedad, limit, offset] = params
        const filtered = rows.filter((row) => (!estado || row.estado === estado) && (!gravedad || row.gravedad === gravedad))
        return { rows: filtered.slice(offset, offset + limit).map((row) => ({ ...row })) }
      }
      throw new Error(`consulta no esperada: ${sql.slice(0, 60)}`)
    },
  }
}

function fakePosPool({ fail = false } = {}) {
  const inserts = []
  return {
    inserts,
    async query(sql, params) {
      if (fail) throw Object.assign(new Error('tabla no existe para +5214431313805'), { code: '42P01' })
      inserts.push({ sql, params })
      return { rows: [] }
    },
  }
}

function setup(rows, options = {}) {
  const clientesPool = fakeClientesPool(rows, options)
  const pool = fakePosPool(options)
  const errors = []
  const service = createBotFallosService({ clientesPool, pool, now: () => NOW, logger: { error: (...args) => errors.push(args) } })
  return { service, clientesPool, pool, errors }
}

const fails = async (promise, status, code) => {
  await assert.rejects(promise, (error) => error instanceof BotFallosError && error.status === status && (!code || error.code === code))
}

test('la auditoría vive en la base del POS y no guarda datos del cliente', () => {
  assert.match(BOT_FALLOS_SCHEMA_SQL, /CREATE TABLE IF NOT EXISTS pos_bot_fallos_auditoria/)
  assert.doesNotMatch(BOT_FALLOS_SCHEMA_SQL, /telefono|nombre/i)
})

test('el resumen junta casos abiertos y estado de la revisión horaria', async () => {
  const { service } = setup(
    [caso(), caso({ id: '8', gravedad: 'baja', cliente_pendiente: false }), caso({ id: '9', estado: 'descartado' })],
    { revision: { revisado_hasta: new Date(NOW - 3_600_000), ultima_corrida: new Date(NOW - 3 * 3_600_000), ultimo_resultado: { conversaciones: 20, casos_detectados: 2, casos_nuevos: 2, errores_ia: 0 } } },
  )
  const resumen = await service.summary()
  assert.deepEqual([resumen.nuevos, resumen.nuevosGraves, resumen.clientesPendientes, resumen.attention], [2, 1, 1, true])
  assert.equal(resumen.revision.conversaciones, 20)
  assert.equal(resumen.revision.detenido, true)
})

test('la lista aplica filtros validados y avisa si hay más páginas', async () => {
  const rows = Array.from({ length: 4 }, (_, index) => caso({ id: String(index + 1), gravedad: index === 3 ? 'baja' : 'alta' }))
  const { service, clientesPool } = setup(rows)
  const primera = await service.list({ gravedad: 'alta', limit: '2' })
  assert.deepEqual([primera.items.length, primera.hasMore], [2, true])
  assert.deepEqual(clientesPool.queries.at(-1).params, [null, 'alta', 3, 0])
  assert.match(clientesPool.queries.at(-1).sql, /ORDER BY CASE estado WHEN 'nuevo' THEN 0/)
  const ultima = await service.list({ gravedad: 'alta', limit: '2', offset: '2' })
  assert.deepEqual([ultima.items.length, ultima.hasMore], [1, false])
  const antes = clientesPool.queries.length
  await fails(service.list({ estado: "nuevo' OR '1'='1" }), 400, 'filtro_invalido')
  assert.equal(clientesPool.queries.length, antes)
})

test('el detalle trae la evidencia y responde 404 o 400 donde corresponde', async () => {
  const { service, clientesPool } = setup([caso()])
  const { caso: detalle } = await service.detail('7')
  assert.equal(detalle.evidencia[0].de, 'cliente')
  assert.equal(detalle.arregloPropuesto, 'Agregar la regla')
  await fails(service.detail('999'), 404, 'no_encontrado')
  const antes = clientesPool.queries.length
  await fails(service.detail('7; DROP TABLE bot_fallos_casos'), 400, 'id_invalido')
  assert.equal(clientesPool.queries.length, antes)
})

test('descartar y resolver a mano guardan estado, quién decidió, nota y auditoría', async () => {
  const { service, clientesPool, pool } = setup([caso(), caso({ id: '8' })])
  const descartado = await service.descartar('7', { nota: ' falsa alarma ', role: 'admin' })
  assert.equal(descartado.caso.estado, 'descartado')
  assert.equal(descartado.caso.decididoPor, 'admin')
  assert.equal(descartado.caso.nota, 'falsa alarma')
  assert.ok(descartado.caso.decididoEn)

  const resuelto = await service.resolverAMano('8', { role: 'admin' })
  assert.equal(resuelto.caso.estado, 'resuelto_a_mano')
  assert.equal(resuelto.caso.nota, null)
  assert.deepEqual(pool.inserts.map(({ params }) => [params[0], params[1], params[2], params[3], params[5], params[6]]), [
    ['7', 'descartar', 'admin', 'nuevo', 'descartado', 'falsa alarma'],
    ['8', 'resuelto_a_mano', 'admin', 'nuevo', 'resuelto_a_mano', null],
  ])
  // La auditoría no lleva teléfonos ni mensajes.
  assert.doesNotMatch(JSON.stringify(pool.inserts), /5214431313805|Hola/)
  assert.equal(clientesPool.rows[0].estado, 'descartado')
})

test('solo el administrador puede cambiar casos (aunque se llame al servicio directo)', async () => {
  const { service, clientesPool } = setup([caso()])
  for (const role of ['gerente', undefined, 'guest']) {
    await fails(service.descartar('7', { role }), 403, 'solo_admin')
    await fails(service.resolverAMano('7', { role }), 403, 'solo_admin')
    await fails(service.corregir('7', { confirmar: true, role }), 403, 'solo_admin')
  }
  assert.equal(clientesPool.rows[0].estado, 'nuevo')
  assert.equal(clientesPool.queries.length, 0)
})

test('corregir exige confirmación y deja el caso en cola', async () => {
  const { service, clientesPool, pool } = setup([caso()])
  for (const confirmar of [undefined, false, 'true', 1]) await fails(service.corregir('7', { confirmar, role: 'admin' }), 400, 'falta_confirmar')
  assert.equal(clientesPool.queries.length, 0)

  const { caso: enviado } = await service.corregir('7', { confirmar: true, role: 'admin' })
  assert.equal(enviado.estado, 'enviado_ia')
  assert.equal(enviado.ia.estado, 'en_cola')
  assert.equal(enviado.ia.enCurso, true)
  assert.equal(enviado.ia.actualizadoEn, new Date(NOW).toISOString())
  assert.equal(enviado.decididoPor, 'admin')
  assert.deepEqual(enviado.acciones, { descartar: false, resolver: false, corregir: false, reintento: false })
  assert.equal(pool.inserts.length, 1)
  assert.equal(pool.inserts[0].params[1], 'corregir_y_desplegar')
})

test('«Corregir y desplegar» no se puede pedir dos veces, ni a la vez', async () => {
  const { service, pool } = setup([caso(), caso({ id: '8' })])
  await service.corregir('7', { confirmar: true, role: 'admin' })
  await fails(service.corregir('7', { confirmar: true, role: 'admin' }), 409, 'estado_no_permitido')
  await fails(service.descartar('7', { role: 'admin' }), 409, 'estado_no_permitido')
  await fails(service.resolverAMano('7', { role: 'admin' }), 409, 'estado_no_permitido')
  assert.equal(pool.inserts.length, 1)

  // Dos clics casi simultáneos: los dos pasan la revisión previa y solo uno gana el UPDATE.
  const resultados = await Promise.allSettled([
    service.corregir('8', { confirmar: true, role: 'admin' }),
    service.corregir('8', { confirmar: true, role: 'admin' }),
  ])
  assert.deepEqual(resultados.map((resultado) => resultado.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(resultados.find((resultado) => resultado.status === 'rejected').reason.status, 409)
  assert.equal(pool.inserts.filter(({ params }) => params[0] === '8').length, 1)
})

test('mientras la IA trabaja no se puede decidir; si falla, se puede reintentar o cerrar', async () => {
  for (const ia of ['en_cola', 'trabajando', 'desplegado']) {
    const { service } = setup([caso({ estado: 'enviado_ia', ia_estado: ia })])
    await fails(service.corregir('7', { confirmar: true, role: 'admin' }), 409, 'estado_no_permitido')
    await fails(service.descartar('7', { role: 'admin' }), 409, 'estado_no_permitido')
  }
  for (const ia of ['pruebas_fallaron', 'revertido', 'error']) {
    const { service } = setup([caso({ estado: 'enviado_ia', ia_estado: ia, ia_detalle: 'falló' })])
    const reintento = await service.corregir('7', { confirmar: true, role: 'admin' })
    assert.equal(reintento.caso.ia.estado, 'en_cola', ia)
    assert.equal(reintento.caso.ia.detalle, null)
    const otro = setup([caso({ estado: 'enviado_ia', ia_estado: ia })])
    assert.equal((await otro.service.resolverAMano('7', { nota: 'lo arreglé yo', role: 'admin' })).caso.estado, 'resuelto_a_mano')
  }
})

test('los casos cerrados no cambian de estado', async () => {
  for (const estado of ['descartado', 'resuelto_a_mano', 'arreglado']) {
    const { service, pool } = setup([caso({ estado, ia_estado: estado === 'arreglado' ? 'desplegado' : null })])
    await fails(service.descartar('7', { role: 'admin' }), 409, 'estado_no_permitido')
    await fails(service.resolverAMano('7', { role: 'admin' }), 409, 'estado_no_permitido')
    await fails(service.corregir('7', { confirmar: true, role: 'admin' }), 409, 'estado_no_permitido')
    assert.equal(pool.inserts.length, 0)
  }
})

test('una nota demasiado larga se rechaza antes de actualizar', async () => {
  const { service, clientesPool } = setup([caso()])
  await fails(service.descartar('7', { nota: 'x'.repeat(501), role: 'admin' }), 400, 'nota_larga')
  assert.equal(clientesPool.rows[0].estado, 'nuevo')
})

test('si falla la auditoría la acción se conserva y el log no lleva datos del cliente', async () => {
  const { service, clientesPool, errors } = setup([caso()], { fail: true })
  const { caso: resultado } = await service.descartar('7', { role: 'admin' })
  assert.equal(resultado.estado, 'descartado')
  assert.equal(clientesPool.rows[0].estado, 'descartado')
  assert.equal(errors.length, 1)
  assert.doesNotMatch(JSON.stringify(errors), /5214431313805|Hola|tabla no existe/)
  assert.match(JSON.stringify(errors), /42P01/)
})
