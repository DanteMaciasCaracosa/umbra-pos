const CORRECTABLE_STATUSES = new Set(['pendiente', 'finalizada', 'inasistencia'])
const TARGET_STATUSES = new Set(['finalizada', 'inasistencia'])

export function validateAttendanceCorrectionReason(value, minLength = 5, maxLength = 500) {
  if (typeof value !== 'string') {
    return {ok: false, error: 'Escribe el motivo administrativo (mínimo 5 caracteres).'}
  }
  const text = value.trim()
  if (text.length < minLength) {
    return {ok: false, error: `Escribe el motivo administrativo (mínimo ${minLength} caracteres).`}
  }
  if (text.length > maxLength) {
    return {ok: false, error: `El motivo no puede superar ${maxLength} caracteres.`}
  }
  return {ok: true, text}
}

export function planAttendanceCorrection({
  currentStatus,
  targetStatus,
  hasActiveVisit = false,
  ticketRequested = false,
  appointmentStart,
  now = Date.now(),
}) {
  if (!CORRECTABLE_STATUSES.has(currentStatus)) {
    return {allowed: false, reason: 'invalid_current_status'}
  }
  if (!TARGET_STATUSES.has(targetStatus)) {
    return {allowed: false, reason: 'invalid_target_status'}
  }
  const start = new Date(appointmentStart).getTime()
  if (!Number.isFinite(start)) return {allowed: false, reason: 'invalid_appointment_start'}
  if (start > now) return {allowed: false, reason: 'appointment_in_future'}
  if (targetStatus === 'inasistencia' && ticketRequested) {
    return {allowed: false, reason: 'ticket_not_allowed_for_no_show'}
  }
  if (targetStatus === 'finalizada' && hasActiveVisit && ticketRequested) {
    return {allowed: false, reason: 'visit_already_registered'}
  }

  const statusChanged = currentStatus !== targetStatus
  const voidVisit = targetStatus === 'inasistencia' && hasActiveVisit
  const registerVisit = targetStatus === 'finalizada' && ticketRequested && !hasActiveVisit
  return {
    allowed: true,
    statusChanged,
    voidVisit,
    registerVisit,
    changed: statusChanged || voidVisit || registerVisit,
  }
}

// These two transitions are not handled by gestion_central_citas. Transitions
// from pendiente are deliberately left to that trigger to avoid double counts.
export function calculateAttendanceCorrectionCounts({
  currentStatus,
  targetStatus,
  inasistencias,
  totalCitas,
}) {
  const noShows = Math.max(0, Number(inasistencias) || 0)
  const visits = Math.max(0, Number(totalCitas) || 0)
  if (currentStatus === 'inasistencia' && targetStatus === 'finalizada') {
    return {
      managedByTrigger: false,
      inasistencias: Math.max(0, noShows - 1),
      totalCitas: visits + 1,
    }
  }
  if (currentStatus === 'finalizada' && targetStatus === 'inasistencia') {
    return {
      managedByTrigger: false,
      inasistencias: noShows + 1,
      totalCitas: Math.max(0, visits - 1),
    }
  }
  return {managedByTrigger: true, inasistencias: noShows, totalCitas: visits}
}
