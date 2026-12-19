import test from 'node:test'
import assert from 'node:assert/strict'
import { ATTENDANCE_CORRECTION_WINDOW_MS } from './attendance-window.js'
import { pendingNoShowMessages, shouldProcessNoShowCandidate } from './appointment-lifecycle.js'
import { isVisitDeletionAllowedForRole, planVisitDeletion } from './visit-deletion.js'

const start = Date.parse('2026-11-06T11:00:00-06:00')

test('eliminar antes de dos horas devuelve la cita a pendiente sin solicitar confirmación de inasistencia', () => {
  const plan = planVisitDeletion({
    appointmentStatus: 'finalizada', appointmentStart: start,
    now: start + 60 * 60 * 1000,
  })
  assert.deepEqual(plan, {
    allowed: true, confirmationRequired: false, markNoShow: false,
    nextAppointmentStatus: 'pendiente',
  })
})

test('una visita anulada antes del límite permanece pendiente y solo el barrido la toma al cumplirse dos horas', () => {
  const early = start + ATTENDANCE_CORRECTION_WINDOW_MS - 1
  const deleted = planVisitDeletion({appointmentStatus:'finalizada', appointmentStart:start, now:early})
  assert.equal(deleted.nextAppointmentStatus, 'pendiente')
  assert.equal(early >= start + ATTENDANCE_CORRECTION_WINDOW_MS, false)
  assert.equal(shouldProcessNoShowCandidate({
    status:'pendiente', hasAnyVisit:true, hasVoidedVisit:true, withinCutover:true,
  }), true, 'cuando la cita llega a la consulta del barrido, una visita anulada no la excluye')
  assert.deepEqual(pendingNoShowMessages({banRequired:false}), ['inasistencia'])
})

test('al cumplirse dos horas el servidor exige confirmación antes de cualquier cambio', () => {
  const plan = planVisitDeletion({
    appointmentStatus: 'finalizada', appointmentStart: start,
    now: start + ATTENDANCE_CORRECTION_WINDOW_MS,
  })
  assert.equal(plan.allowed, false)
  assert.equal(plan.confirmationRequired, true)
  assert.equal(plan.markNoShow, true)
})

test('una eliminación confirmada después de dos horas marca la cita como inasistencia inmediatamente', () => {
  const plan = planVisitDeletion({
    appointmentStatus: 'finalizada', appointmentStart: start,
    confirmedAfterTwoHours: true,
    now: start + ATTENDANCE_CORRECTION_WINDOW_MS + 1,
  })
  assert.equal(plan.allowed, true)
  assert.equal(plan.markNoShow, true)
  assert.equal(plan.nextAppointmentStatus, 'inasistencia')
  assert.deepEqual(pendingNoShowMessages({banRequired:false}), ['inasistencia'],
    'el outbox existente deja lista la plantilla de inasistencia para envío inmediato')
})

test('el borrado no se habilita para citas canceladas o ya marcadas como inasistencia', () => {
  for (const appointmentStatus of ['cancelada', 'inasistencia']) {
    assert.equal(planVisitDeletion({appointmentStatus, appointmentStart: start}).allowed, false)
  }
})

test('el gerente puede eliminar un registro antes y después de 2 h (después queda inasistencia, con confirmación)', () => {
  const beforeLimit = planVisitDeletion({
    appointmentStatus: 'finalizada',
    appointmentStart: '2026-12-17T10:00:00-06:00',
    now: Date.parse('2026-12-17T11:00:00-06:00'),
  })
  const afterLimit = planVisitDeletion({
    appointmentStatus: 'finalizada',
    appointmentStart: '2026-12-17T10:00:00-06:00',
    now: Date.parse('2026-12-17T12:00:00-06:00'),
    confirmedAfterTwoHours: true,
  })
  assert.equal(isVisitDeletionAllowedForRole('gerente', beforeLimit), true)
  assert.equal(isVisitDeletionAllowedForRole('gerente', afterLimit), true)
  assert.equal(isVisitDeletionAllowedForRole(undefined, afterLimit), false)
  assert.equal(isVisitDeletionAllowedForRole('admin', afterLimit), true)
})
