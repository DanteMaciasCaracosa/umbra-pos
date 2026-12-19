import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { removeTicketsByIdFromPosState } from './pos-state.js'
import {
  calculateAttendanceCorrectionCounts,
  planAttendanceCorrection,
  validateAttendanceCorrectionReason,
} from './attendance-correction.js'
import { canCorrectAttendanceForRole } from './attendance-window.js'
import {
  manualNoShowBanTransition,
  shouldAutoBanForNoShows,
  shouldReverseAutomaticBan,
} from './no-show-correction.js'
import { pendingNoShowMessages } from './appointment-lifecycle.js'

const start = Date.parse('2026-11-10T11:00:00-06:00')
const apiSource = readFileSync(fileURLToPath(new URL('./index.js', import.meta.url)), 'utf8')
const detailSource = readFileSync(
  fileURLToPath(new URL('../src/components/views/CitasAdministracion.tsx', import.meta.url)),
  'utf8',
)

test('solo admin puede corregir asistencia aunque la ventana de dos horas haya cerrado', () => {
  assert.equal(canCorrectAttendanceForRole('admin'), true)
  assert.equal(canCorrectAttendanceForRole('gerente', 'finalizada'), true)
  assert.equal(canCorrectAttendanceForRole('gerente', 'inasistencia'), false)
  assert.equal(canCorrectAttendanceForRole('barbero'), false)
  assert.equal(planAttendanceCorrection({
    currentStatus: 'inasistencia', targetStatus: 'finalizada',
    appointmentStart: start, now: start + 8 * 60 * 60 * 1000,
  }).allowed, true)
})

test('inasistencia a asistencia cambia el estado una sola vez y elimina un no-show del conteo', () => {
  const first = planAttendanceCorrection({
    currentStatus: 'inasistencia', targetStatus: 'finalizada', appointmentStart: start,
  })
  assert.equal(first.statusChanged, true)
  assert.deepEqual(calculateAttendanceCorrectionCounts({
    currentStatus: 'inasistencia', targetStatus: 'finalizada', inasistencias: 1, totalCitas: 4,
  }), {managedByTrigger: false, inasistencias: 0, totalCitas: 5})
  const repeated = planAttendanceCorrection({
    currentStatus: 'finalizada', targetStatus: 'finalizada', appointmentStart: start,
  })
  assert.equal(repeated.changed, false)
})

test('asistencia a inasistencia actualiza los contadores una sola vez', () => {
  assert.deepEqual(calculateAttendanceCorrectionCounts({
    currentStatus: 'finalizada', targetStatus: 'inasistencia', inasistencias: 1, totalCitas: 4,
  }), {managedByTrigger: false, inasistencias: 2, totalCitas: 3})
  assert.deepEqual(calculateAttendanceCorrectionCounts({
    currentStatus: 'finalizada', targetStatus: 'inasistencia', inasistencias: 0, totalCitas: 0,
  }), {managedByTrigger: false, inasistencias: 1, totalCitas: 0})
})

test('pendiente a asistida o inasistencia delega los contadores al trigger existente', () => {
  assert.deepEqual(calculateAttendanceCorrectionCounts({
    currentStatus: 'pendiente', targetStatus: 'finalizada', inasistencias: 1, totalCitas: 4,
  }), {managedByTrigger: true, inasistencias: 1, totalCitas: 4})
  assert.deepEqual(calculateAttendanceCorrectionCounts({
    currentStatus: 'pendiente', targetStatus: 'inasistencia', inasistencias: 1, totalCitas: 4,
  }), {managedByTrigger: true, inasistencias: 1, totalCitas: 4})
})

test('la segunda inasistencia aplica bloqueo y al bajar a una revierte solo un bloqueo automático', () => {
  assert.equal(shouldAutoBanForNoShows({inasistencias: 2, estado: 'activo'}), true)
  assert.deepEqual(manualNoShowBanTransition({
    estado: 'baneado', inasistencias: 1, lastAction: 'ban', lastAdminUser: 'auto:inasistencia',
  }), {shouldBan: false, shouldUnban: true})
  assert.equal(shouldReverseAutomaticBan({
    wasBanned: true, inasistencias: 1, lastAction: 'ban', lastAdminUser: 'admin',
  }), false)
})

test('una cita futura, cancelada o una instrucción de inasistencia con ticket no se acepta', () => {
  assert.equal(planAttendanceCorrection({
    currentStatus: 'pendiente', targetStatus: 'finalizada',
    appointmentStart: start, now: start - 1,
  }).reason, 'appointment_in_future')
  assert.equal(planAttendanceCorrection({
    currentStatus: 'cancelada', targetStatus: 'inasistencia', appointmentStart: start,
  }).reason, 'invalid_current_status')
  assert.equal(planAttendanceCorrection({
    currentStatus: 'finalizada', targetStatus: 'inasistencia',
    appointmentStart: start, ticketRequested: true,
  }).reason, 'ticket_not_allowed_for_no_show')
})

test('el ticket erróneo se anula al asignar inasistencia y puede registrarse al corregir a asistida', () => {
  assert.deepEqual(planAttendanceCorrection({
    currentStatus: 'finalizada', targetStatus: 'inasistencia',
    hasActiveVisit: true, appointmentStart: start,
  }), {allowed: true, statusChanged: true, voidVisit: true, registerVisit: false, changed: true})
  assert.equal(planAttendanceCorrection({
    currentStatus: 'inasistencia', targetStatus: 'finalizada',
    ticketRequested: true, appointmentStart: start,
  }).registerVisit, true)
})

test('una cita asistida con ticket no acepta registrar un segundo ticket', () => {
  assert.equal(planAttendanceCorrection({
    currentStatus: 'finalizada', targetStatus: 'finalizada',
    hasActiveVisit: true, ticketRequested: true, appointmentStart: start,
  }).reason, 'visit_already_registered')
})

test('la eliminación de una inasistencia mantiene el contador en cero y no crea contadores negativos', () => {
  assert.deepEqual(calculateAttendanceCorrectionCounts({
    currentStatus: 'inasistencia', targetStatus: 'finalizada', inasistencias: 0, totalCitas: 0,
  }), {managedByTrigger: false, inasistencias: 0, totalCitas: 1})
})

test('el motivo administrativo es obligatorio, recortado y acotado', () => {
  assert.deepEqual(validateAttendanceCorrectionReason('  Barbero olvidó registrar  '), {
    ok: true, text: 'Barbero olvidó registrar',
  })
  assert.equal(validateAttendanceCorrectionReason('   ').ok, false)
  assert.equal(validateAttendanceCorrectionReason('motivo demasiado largo', 5, 10).ok, false)
})

test('anular el ticket saca servicios y propinas de la fuente POS que alimenta caja y comisiones', () => {
  const state = { '2026-11-10': {tickets: [
    {id: 'bad-ticket', items: [{serviceId: 'corte', quantity: 1}], tip: 50},
    {id: 'other-ticket', items: [{serviceId: 'barba', quantity: 1}], tip: 0},
  ]} }
  const next = removeTicketsByIdFromPosState(state, new Set(['bad-ticket']))
  assert.deepEqual(next['2026-11-10'].tickets.map((ticket) => ticket.id), ['other-ticket'])
  assert.equal(state['2026-11-10'].tickets.length, 2, 'la copia previa no se muta')
})

test('Calendar conserva el rojo para inasistencia y encola quitarlo al corregir a asistida', () => {
  assert.match(apiSource, /estado_recordatorio='inasistencia_color_clear_pending'/)
  assert.match(apiSource, /status_cita='inasistencia' AND estado_recordatorio IS DISTINCT FROM 'inasistencia_pintado'/)
  assert.match(apiSource, /action: 'clear'/)
  assert.match(apiSource, /plan\.changed[\s\S]{0,120}flushNoShowCalendarColorQueue\(\)/)
})

test('la cola no duplica avisos aceptados y cancela avisos pendientes al retirar una inasistencia', () => {
  assert.deepEqual(pendingNoShowMessages({
    inasistenciaSentAt: 'accepted', banRequired: true, banSentAt: 'accepted',
  }), [])
  assert.deepEqual(pendingNoShowMessages({banRequired: true, cancelledAt: 'corrected'}), [])
  assert.match(apiSource, /pg_try_advisory_lock\(720124, 2\)/)
  assert.match(apiSource, /pg_advisory_lock\(720124, 2\)/)
  assert.match(apiSource, /if \(cita && canCorrectNoShowForRole\(req\.adminRol, cita\.status_cita\)\) \{\s+await posClient\.query\('SELECT pg_advisory_lock/)
  assert.match(apiSource, /notificationLockClient = await pool\.connect\(\)[\s\S]{0,120}pg_advisory_lock\(720124, 2\)/)
  assert.match(apiSource, /await client\.query\('COMMIT'\)[\s\S]{0,180}notificationLockClient\.query\('SELECT pg_advisory_unlock/)
  assert.match(apiSource, /cancelled_at=COALESCE\(cancelled_at,now\(\)\)[\s\S]{0,240}apology_status=CASE WHEN inasistencia_sent_at IS NOT NULL/)
  assert.match(apiSource, /ban_required=CASE[\s\S]{0,160}ban_sent_at IS NULL/)
  assert.doesNotMatch(apiSource, /provider_message_id=NULL,\s*inasistencia_sent_at=NULL/)
})

test('la auditoría persiste estado anterior/nuevo, motivo, rol, contadores y hora de creación', () => {
  assert.match(apiSource, /INSERT INTO admin_audit \(admin_user,accion,cliente_telefono,cita_id,detalle\)[\s\S]{0,150}corregir_asistencia/)
  assert.match(apiSource, /estadoAnterior: cita\.status_cita[\s\S]{0,150}motivo: reason[\s\S]{0,100}corregidoPor: req\.adminRol/)
  assert.match(apiSource, /RETURNING created_at/)
})

test('la corrección móvil usa un diálogo de pantalla baja con controles táctiles y motivo requerido', () => {
  assert.match(detailSource, /max-h-\[94vh\]/)
  assert.match(detailSource, /items-end[\s\S]{0,100}sm:items-center/)
  assert.match(detailSource, /min-h-12/)
  assert.match(detailSource, /Motivo administrativo \(obligatorio\)/)
  assert.match(detailSource, /maxLength=\{500\}/)
})

test('un bloqueo administrativo manual nunca satisface la condición de desbloqueo automático', () => {
  const manualBan = manualNoShowBanTransition({
    estado: 'baneado', inasistencias: 1, lastAction: 'ban', lastAdminUser: 'admin',
  })
  assert.deepEqual(manualBan, {shouldBan: false, shouldUnban: false})
})
