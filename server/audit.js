export const AUDIT_ACTIONS = Object.freeze([
  'respondio',
  'marco_atendida',
  'deshizo_atendida',
  'envio_archivo',
  'uso_ia',
  'cambio_caso_fallo',
  'bloqueado_horario',
  'bloqueado_ventana',
])

export const AUDIT_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_auditoria_eventos (
    id BIGSERIAL PRIMARY KEY,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    rol TEXT NOT NULL CHECK (rol IN ('admin','gerente')),
    accion TEXT NOT NULL,
    conversation_id TEXT,
    cita_id BIGINT,
    detalle JSONB NOT NULL DEFAULT '{}'::jsonb
  );
  CREATE INDEX IF NOT EXISTS pos_auditoria_eventos_at_idx
    ON pos_auditoria_eventos (at DESC);
  CREATE INDEX IF NOT EXISTS pos_auditoria_eventos_cita_idx
    ON pos_auditoria_eventos (cita_id, at DESC);
`

function safeId(value) {
  if (value === null || value === undefined || value === '') return null
  const text = String(value)
  return /^[1-9]\d{0,17}$/.test(text) ? text : null
}

function safeDetail(detail = {}) {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return {}
  const allowed = ['errorCode', 'windowStart', 'windowEnd']
  return Object.fromEntries(allowed
    .filter((key) => typeof detail[key] === 'string' && detail[key].length <= 100)
    .map((key) => [key, detail[key]]))
}

export async function writeAuditEvent(pool, event) {
  if (!pool || !event || !['admin', 'gerente'].includes(event.role)) return false
  if (!AUDIT_ACTIONS.includes(event.action)) return false
  await pool.query(
    `INSERT INTO pos_auditoria_eventos
       (rol, accion, conversation_id, cita_id, detalle)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      event.role,
      event.action,
      safeId(event.conversationId),
      safeId(event.citaId),
      JSON.stringify(safeDetail(event.detail)),
    ],
  )
  return true
}
