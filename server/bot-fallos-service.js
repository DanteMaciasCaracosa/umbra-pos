// Servicio de "Fallos del bot". Lee y actualiza bot_fallos_casos (base de
// clientes) y guarda la auditoría de cada acción en la base del POS.
// Recibe sus dependencias por parámetro para poder probarlo sin base de datos.
import {
  ACCIONES,
  actionAllowed,
  actionBlockedMessage,
  BotFallosError,
  buildSummary,
  IA_REINTENTABLES,
  normalizeCase,
  validateCaseId,
  validateFilters,
  validateNote,
} from './bot-fallos.js'

export const BOT_FALLOS_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_bot_fallos_auditoria (
    id BIGSERIAL PRIMARY KEY,
    caso_id TEXT NOT NULL,
    accion TEXT NOT NULL CHECK (accion IN ('descartar','resuelto_a_mano','corregir_y_desplegar')),
    rol TEXT NOT NULL CHECK (rol IN ('admin','gerente')),
    estado_antes TEXT,
    ia_estado_antes TEXT,
    estado_despues TEXT,
    nota TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS pos_bot_fallos_auditoria_caso_idx ON pos_bot_fallos_auditoria (caso_id, created_at DESC);
`

const CASE_COLUMNS = `
  id::text AS id, ocurrio_en, conversacion_id::text AS conversacion_id, cliente_nombre, cliente_telefono,
  origen, tipo, gravedad, resumen, pidio_cliente, hizo_bot, causa_probable, arreglo_propuesto,
  cliente_pendiente, evidencia, estado, decidido_por, decidido_en, nota,
  ia_estado, ia_detalle, ia_actualizado_en, ia_commit_url, desplegado_en
`

// Casos que todavía se pueden decidir: nuevos o con una corrección que falló.
const DECIDABLE_SQL = `(estado = 'nuevo' OR (estado = 'enviado_ia' AND ia_estado = ANY($2::text[])))`

const ORDER_SQL = `
  ORDER BY CASE estado WHEN 'nuevo' THEN 0 WHEN 'enviado_ia' THEN 1 ELSE 2 END,
           CASE gravedad WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END,
           ocurrio_en DESC
`

export function createBotFallosService({ clientesPool, pool, now = () => Date.now(), logger = console }) {
  async function fetchCase(id) {
    const result = await clientesPool.query(`SELECT ${CASE_COLUMNS} FROM bot_fallos_casos WHERE id::text = $1`, [id])
    return result.rows[0] || null
  }

  async function audit({ casoId, accion, rol, antes, estadoDespues, nota }) {
    // La acción ya se aplicó: si la auditoría falla se registra el error (sin
    // datos del cliente) y no se deshace lo que el administrador decidió.
    try {
      await pool.query(
        `INSERT INTO pos_bot_fallos_auditoria (caso_id, accion, rol, estado_antes, ia_estado_antes, estado_despues, nota)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [casoId, accion, rol, antes.estado ?? null, antes.ia_estado ?? null, estadoDespues, nota ?? null],
      )
    } catch (error) {
      logger.error('bot-fallos: no se pudo guardar la auditoría', error?.code || 'error')
    }
  }

  function requireAdminRole(role) {
    if (role !== 'admin') throw new BotFallosError('Solo el administrador puede hacer esto.', 403, 'solo_admin')
  }

  async function summary() {
    const [open, revision] = await Promise.all([
      clientesPool.query(
        `SELECT id::text AS id, estado, gravedad, cliente_pendiente, cliente_telefono, ia_estado
         FROM bot_fallos_casos WHERE estado IN ('nuevo','enviado_ia') LIMIT 2000`,
      ),
      clientesPool.query(`SELECT revisado_hasta, ultima_corrida, ultimo_resultado FROM bot_revision_estado WHERE id = 'revision_horaria'`),
    ])
    return buildSummary(open.rows, revision.rows[0] || null, now())
  }

  async function list(query) {
    const filters = validateFilters(query)
    const params = [filters.estado, filters.gravedad, filters.limit + 1, filters.offset]
    const result = await clientesPool.query(
      `SELECT ${CASE_COLUMNS} FROM bot_fallos_casos
       WHERE ($1::text IS NULL OR estado = $1) AND ($2::text IS NULL OR gravedad = $2)
       ${ORDER_SQL} LIMIT $3 OFFSET $4`,
      params,
    )
    const hasMore = result.rows.length > filters.limit
    return {
      items: result.rows.slice(0, filters.limit).map((row) => normalizeCase(row)),
      hasMore,
      offset: filters.offset,
    }
  }

  async function detail(rawId) {
    const id = validateCaseId(rawId)
    const row = await fetchCase(id)
    if (!row) throw new BotFallosError('No se encontró el caso.', 404, 'no_encontrado')
    return { caso: normalizeCase(row, { detail: true }) }
  }

  // Cambia el estado solo si el caso sigue en un estado decidible. El UPDATE
  // condicionado evita que dos clics (o dos personas) manden el mismo caso dos veces.
  async function transition(rawId, { accion, role, nota, sets, estadoDespues, extraParams = () => [] }) {
    requireAdminRole(role)
    const id = validateCaseId(rawId)
    const note = validateNote(nota)
    const before = await fetchCase(id)
    if (!before) throw new BotFallosError('No se encontró el caso.', 404, 'no_encontrado')
    if (!actionAllowed(before, accion)) throw new BotFallosError(actionBlockedMessage(before), 409, 'estado_no_permitido')

    const params = [id, IA_REINTENTABLES, role, ...extraParams(note)]
    const result = await clientesPool.query(
      `UPDATE bot_fallos_casos SET ${sets}
       WHERE id::text = $1 AND ${DECIDABLE_SQL}
       RETURNING ${CASE_COLUMNS}`,
      params,
    )
    if (!result.rows[0]) {
      const current = await fetchCase(id)
      throw new BotFallosError(actionBlockedMessage(current || before), 409, 'estado_no_permitido')
    }
    await audit({ casoId: id, accion, rol: role, antes: before, estadoDespues, nota: note })
    return { caso: normalizeCase(result.rows[0], { detail: true }) }
  }

  const closeSets = `estado = $4::text, decidido_por = $3, decidido_en = now(), nota = COALESCE($5::text, nota)`

  const descartar = (id, { nota, role }) =>
    transition(id, { accion: ACCIONES.DESCARTAR, role, nota, sets: closeSets, estadoDespues: 'descartado', extraParams: (note) => ['descartado', note] })

  const resolverAMano = (id, { nota, role }) =>
    transition(id, { accion: ACCIONES.RESUELTO_A_MANO, role, nota, sets: closeSets, estadoDespues: 'resuelto_a_mano', extraParams: (note) => ['resuelto_a_mano', note] })

  const corregir = async (id, { confirmar, role }) => {
    if (confirmar !== true) throw new BotFallosError('Falta confirmar la corrección.', 400, 'falta_confirmar')
    return transition(id, {
      accion: ACCIONES.CORREGIR,
      role,
      sets: `estado = 'enviado_ia', ia_estado = 'en_cola', ia_actualizado_en = now(), decidido_por = $3, decidido_en = now()`,
      estadoDespues: 'enviado_ia',
    })
  }

  return { summary, list, detail, descartar, resolverAMano, corregir }
}
