import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  addDateKeyDays,
  buildCalendarCancellationRequest,
  canQueryAppointmentDate,
  canCancelAppointment,
  noShowTemplateVariables,
  noShowAppealWindow,
  pendingNoShowMessages,
  shouldProcessNoShowCandidate,
} from './appointment-lifecycle.js'

const apiSource = readFileSync(fileURLToPath(new URL('./index.js', import.meta.url)), 'utf8')
const now = Date.parse('2026-10-30T12:00:00-06:00')
const start = Date.parse('2026-10-30T10:00:00-06:00')

test('una cita cancelable se mantiene abierta hasta, pero no incluye, las dos horas exactas', () => {
  assert.equal(canCancelAppointment({status: 'pendiente', appointmentStart: start, now: start + 2 * 60 * 60 * 1000 - 1}), true)
  assert.equal(canCancelAppointment({status: 'pendiente', appointmentStart: start, now: start + 2 * 60 * 60 * 1000}), false)
  assert.equal(canCancelAppointment({status: 'cancelada', appointmentStart: start, now}), false)
  assert.equal(canCancelAppointment({status: 'finalizada', appointmentStart: start, now}), false)
  assert.equal(canCancelAppointment({status: 'inasistencia', appointmentStart: start, now}), false)
})

test('la cancelación de Calendar siempre lleva el ID exacto de la cita y del evento', () => {
  assert.deepEqual(buildCalendarCancellationRequest({
    id: 8123,
    google_event_id: 'calendar-event-exact-8123',
    inicio: '2026-10-30T09:00:00-06:00',
    cliente_telefono: '4431313805',
  }), {
    action: 'delete',
    CitaId: '8123',
    GoogleEventId: 'calendar-event-exact-8123',
    Fecha: '2026-10-30T15:00:00.000Z',
    Telefono: '4431313805',
  })
  assert.equal(buildCalendarCancellationRequest({id: 8123, inicio: '2026-10-30T09:00:00-06:00'}), null)
})

test('un pendiente sin visita pasa a revisión de no-show al corte; no antes ni si se canceló', () => {
  assert.equal(shouldProcessNoShowCandidate({status: 'pendiente', withinCutover: true}), true)
  assert.equal(shouldProcessNoShowCandidate({status: 'pendiente', withinCutover: false}), false)
  assert.equal(shouldProcessNoShowCandidate({status: 'cancelada', withinCutover: true}), false)
})

test('una cita finalizada sin visita POS no se convierte en inasistencia por backfill', () => {
  assert.equal(shouldProcessNoShowCandidate({status: 'finalizada', withinCutover: true}), false)
  assert.equal(shouldProcessNoShowCandidate({status: 'finalizada', hasActiveVisit: true, hasAnyVisit: true, withinCutover: true}), false)
  assert.equal(shouldProcessNoShowCandidate({status: 'finalizada', hasAnyVisit: true, withinCutover: true}), false)
  assert.equal(shouldProcessNoShowCandidate({status: 'finalizada', hasAnyVisit: true, hasVoidedVisit: true, explicitlyUndoneToday: true}), true)
  assert.equal(shouldProcessNoShowCandidate({status: 'finalizada', hasVoidedVisit: true, explicitlyUndoneToday: false}), false)
})

test('el endpoint automático rechaza finalizadas sin una visita POS anulada confirmada', () => {
  assert.match(apiSource, /cita\.status_cita === 'finalizada' && !confirmedVisitDeletion && !explicitlyUndoneToday/)
})

test('el outbox envía inasistencia primero y después solo el baneo automático requerido', () => {
  assert.deepEqual(pendingNoShowMessages({banRequired: false}), ['inasistencia'])
  assert.deepEqual(pendingNoShowMessages({inasistenciaSentAt: 'sent', banRequired: true}), ['automatic_ban'])
  assert.deepEqual(pendingNoShowMessages({banRequired: true}), ['inasistencia', 'automatic_ban'])
  assert.deepEqual(pendingNoShowMessages({
    banRequired:true, inasistenciaDeliveryStatus:'sent',
  }), ['automatic_ban'])
  assert.deepEqual(pendingNoShowMessages({
    banRequired:true, inasistenciaDeliveryStatus:'unknown',
  }), [])
  assert.deepEqual(pendingNoShowMessages({
    banRequired:true, banDeliveryStatus:'unknown',
  }), ['inasistencia'])
  assert.deepEqual(pendingNoShowMessages({banRequired: true, cancelledAt: 'corrected'}), [])
  assert.deepEqual(pendingNoShowMessages({inasistenciaSentAt: 'sent', banRequired: true, banSentAt: 'sent'}), [])
})

test('la apelación vence 24 horas después de la hora programada, incluyendo el límite exacto', () => {
  const appointmentStart = Date.parse('2026-11-02T11:00:00-06:00')
  const hour = 60 * 60 * 1000
  const minute = 60 * 1000
  for (const hoursAfter of [2, 12]) {
    assert.equal(noShowAppealWindow({
      appointmentStart, now:appointmentStart + hoursAfter * hour,
    }).eligible, true)
  }
  assert.equal(noShowAppealWindow({
    appointmentStart, now:appointmentStart + 23 * hour + 59 * minute,
  }).eligible, true)
  assert.deepEqual(noShowAppealWindow({
    appointmentStart, now:appointmentStart + 24 * hour,
  }), {
    eligible:true, reason:null, deadline:'2026-11-03T17:00:00.000Z',
  })
  assert.equal(noShowAppealWindow({
    appointmentStart, now:appointmentStart + 24 * hour + minute,
  }).reason, 'appeal_expired')
  assert.equal(noShowAppealWindow({
    appointmentStart, now:appointmentStart + 5 * 24 * hour,
  }).eligible, false)
  assert.equal(noShowAppealWindow({appointmentStart:'invalid',now}).eligible, false)
})

test('la agenda permite cualquier fecha pasada, hoy y hasta siete días futuros', () => {
  const today = '2026-11-03'
  assert.equal(addDateKeyDays(today, 7), '2026-11-10')
  assert.equal(canQueryAppointmentDate('2019-01-01', today), true)
  assert.equal(canQueryAppointmentDate(today, today), true)
  assert.equal(canQueryAppointmentDate('2026-11-10', today), true)
  assert.equal(canQueryAppointmentDate('2026-11-11', today), false)
  assert.equal(canQueryAppointmentDate('2026-02-30', today), false)
})

test('la plantilla de inasistencia recibe fecha y contador posterior leído desde la base de datos', () => {
  assert.deepEqual(noShowTemplateVariables({
    customerName: 'Joel',
    appointmentStart: '2026-01-02T16:00:00.000Z',
    inasistencias:1,
  }), {
    nombre: 'Joel', dia: '2', mes: 'enero', anio: '2026', hora: '10:00 a. m.',
    inasistencias:'1',
  })
  assert.equal(noShowTemplateVariables({
    appointmentStart:'2026-01-02T16:00:00.000Z', inasistencias:2,
  }).inasistencias, '2')
  assert.throws(() => noShowTemplateVariables({
    appointmentStart:'2026-01-02T16:00:00.000Z',
  }), /contador actual/)
  assert.match(apiSource, /SELECT nombre, COALESCE\(inasistencias,0\)::integer AS inasistencias/)
  assert.match(apiSource, /inasistencias: customer\.inasistencias/)
})

test('el barrido limita el historial y prioriza pendientes para que no los tape el backlog', () => {
  assert.match(apiSource, /c\.inicio >= now\(\) - INTERVAL '30 days'/)
  assert.match(apiSource, /ORDER BY CASE WHEN c\.status_cita = 'pendiente' THEN 0 ELSE 1 END, c\.inicio/)
})
