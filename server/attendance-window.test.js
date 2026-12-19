import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ATTENDANCE_CORRECTION_WINDOW_MS,
  canCorrectAttendanceForRole,
  canCorrectVisitForRole,
  canCorrectNoShowForRole,
  canEditRegisteredVisitForRole,
  isAttendanceCorrectionOpen,
  isNoShowDue,
  isSameMexicoDay,
} from './attendance-window.js'

test('la corrección cierra exactamente dos horas después de la cita', () => {
  const start = Date.parse('2026-10-13T09:00:00-06:00')
  const deadline = start + ATTENDANCE_CORRECTION_WINDOW_MS

  assert.equal(isAttendanceCorrectionOpen(start, start - 1), false)
  assert.equal(isAttendanceCorrectionOpen(start, deadline - 1), true)
  assert.equal(isNoShowDue(start, deadline - 1), false)
  assert.equal(isAttendanceCorrectionOpen(start, deadline), false)
  assert.equal(isNoShowDue(start, deadline), true)
})

test('una fecha de cita inválida nunca abre ni dispara el periodo', () => {
  assert.equal(isAttendanceCorrectionOpen('invalid-date'), false)
  assert.equal(isNoShowDue('invalid-date'), false)
})

test('admin puede deshacer visitas históricas; gerente conserva el límite de dos horas para deshacer', () => {
  const start = Date.parse('2026-10-13T09:00:00-06:00')
  const sameDayAfterWindow = Date.parse('2026-10-13T12:00:00-06:00')
  const nextDay = Date.parse('2026-10-14T09:00:00-06:00')
  assert.equal(canCorrectVisitForRole('gerente', start, sameDayAfterWindow), false)
  assert.equal(canCorrectVisitForRole('admin', start, sameDayAfterWindow), true)
  assert.equal(canCorrectVisitForRole('gerente', start, nextDay), false)
  assert.equal(canCorrectVisitForRole('admin', start, nextDay), true)
  assert.equal(isSameMexicoDay(start, sameDayAfterWindow), true)
  assert.equal(isSameMexicoDay(start, nextDay), false)
})

test('admin edita cualquier visita; gerente edita sus tickets y visitas ligadas a citas', () => {
  assert.equal(canEditRegisteredVisitForRole('admin', 'admin'), true)
  assert.equal(canEditRegisteredVisitForRole('admin', 'gerente'), true)
  assert.equal(canEditRegisteredVisitForRole('gerente', 'gerente'), true)
  assert.equal(canEditRegisteredVisitForRole('gerente', 'admin'), false)
  assert.equal(canEditRegisteredVisitForRole('gerente', 'admin', true), true)
  assert.equal(canEditRegisteredVisitForRole('otro', 'gerente'), false)
})

test('solo admin puede corregir citas marcadas como inasistencia', () => {
  assert.equal(canCorrectNoShowForRole('admin', 'inasistencia'), true)
  assert.equal(canCorrectNoShowForRole('gerente', 'inasistencia'), false)
  assert.equal(canCorrectNoShowForRole('gerente', 'pendiente'), false)
  assert.equal(canCorrectNoShowForRole('otro', 'inasistencia'), false)
})

test('el plazo de apelación del cliente no limita una corrección administrativa histórica', () => {
  const start = Date.parse('2026-10-13T09:00:00-06:00')
  const threeDaysLater = Date.parse('2026-10-16T09:00:00-06:00')
  assert.equal(threeDaysLater - start > 24 * 60 * 60 * 1000, true)
  assert.equal(canCorrectNoShowForRole('admin', 'inasistencia'), true)
  assert.equal(canCorrectNoShowForRole('gerente', 'inasistencia'), false)
})

test('solo admin tiene permiso para corrección administrativa de asistencia', () => {
  assert.equal(canCorrectAttendanceForRole('admin'), true)
  assert.equal(canCorrectAttendanceForRole('gerente'), false)
  assert.equal(canCorrectAttendanceForRole('gerente', 'finalizada'), true)
  assert.equal(canCorrectAttendanceForRole('gerente', 'inasistencia'), false)
  assert.equal(canCorrectAttendanceForRole('barbero'), false)
})
