import test from 'node:test'
import assert from 'node:assert/strict'
import { AUDIT_ACTIONS, AUDIT_SCHEMA_SQL, writeAuditEvent } from './audit.js'

test('el esquema de auditoría solo guarda rol, acción, IDs y detalle JSON, sin columnas de contacto o mensaje', () => {
  assert.match(AUDIT_SCHEMA_SQL, /pos_auditoria_eventos/)
  assert.doesNotMatch(AUDIT_SCHEMA_SQL, /telefono|phone|mensaje|contenido/i)
  assert.deepEqual(AUDIT_ACTIONS, [
    'respondio', 'marco_atendida', 'deshizo_atendida', 'envio_archivo',
    'uso_ia', 'cambio_caso_fallo', 'bloqueado_horario', 'bloqueado_ventana',
  ])
})

test('registra solo los campos permitidos y descarta texto, teléfonos y IDs inválidos', async () => {
  const writes = []
  const pool = { query: async (...args) => writes.push(args) }
  assert.equal(await writeAuditEvent(pool, {
    role: 'gerente',
    action: 'bloqueado_ventana',
    conversationId: '987654',
    citaId: '1234',
    detail: {
      windowStart: '2026-12-17T16:00:00.000Z',
      windowEnd: '2026-12-17T18:00:00.000Z',
      message: 'No guardar mensajes',
      phone: '4421234567',
    },
  }), true)
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0][1], [
    'gerente', 'bloqueado_ventana', '987654', '1234',
    JSON.stringify({
      windowStart: '2026-12-17T16:00:00.000Z',
      windowEnd: '2026-12-17T18:00:00.000Z',
    }),
  ])
  assert.equal(await writeAuditEvent(pool, { role: 'gerente', action: 'arbitrario' }), false)
  assert.equal(await writeAuditEvent(pool, { role: 'invitado', action: 'respondio' }), false)
})
