import { isNoShowDue } from './attendance-window.js'

export function planVisitDeletion({
  appointmentStatus,
  appointmentStart,
  confirmedAfterTwoHours = false,
  now = Date.now(),
}) {
  if (!appointmentStatus) {
    return {allowed: true, confirmationRequired: false, markNoShow: false, nextAppointmentStatus: null}
  }
  if (!['pendiente', 'finalizada'].includes(appointmentStatus)) {
    return {allowed: false, confirmationRequired: false, markNoShow: false, reason: 'invalid_status'}
  }

  const markNoShow = isNoShowDue(appointmentStart, now)
  if (markNoShow && !confirmedAfterTwoHours) {
    return {allowed: false, confirmationRequired: true, markNoShow: true, reason: 'confirmation_required'}
  }
  return {
    allowed: true,
    confirmationRequired: false,
    markNoShow,
    nextAppointmentStatus: markNoShow ? 'inasistencia' : 'pendiente',
  }
}

// 19-dic-2026 (pedido de Dante): el gerente también puede eliminar un registro aunque ya pasaron 2 h
// y la cita quede como inasistencia (siempre con la confirmación explícita). Ajustar o quitar
// inasistencias, strikes y baneos sigue siendo solo del administrador.
export function isVisitDeletionAllowedForRole(role, deletionPlan) {
  return role === 'admin' || role === 'gerente'
}
