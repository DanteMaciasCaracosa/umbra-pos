export const ATTENDANCE_CORRECTION_WINDOW_MS = 2 * 60 * 60 * 1000

export function isAttendanceCorrectionOpen(appointmentStart, now = Date.now()) {
  const startedAt = new Date(appointmentStart).getTime()
  return Number.isFinite(startedAt)
    && now >= startedAt
    && now < startedAt + ATTENDANCE_CORRECTION_WINDOW_MS
}

export function isNoShowDue(appointmentStart, now = Date.now()) {
  const startedAt = new Date(appointmentStart).getTime()
  return Number.isFinite(startedAt) && now >= startedAt + ATTENDANCE_CORRECTION_WINDOW_MS
}

export function mexicoDateKey(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value))
  const get = (type) => parts.find((part) => part.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function isSameMexicoDay(first, second = Date.now()) {
  const firstTime = new Date(first).getTime()
  const secondTime = new Date(second).getTime()
  return Number.isFinite(firstTime) && Number.isFinite(secondTime)
    && mexicoDateKey(firstTime) === mexicoDateKey(secondTime)
}

export function canCorrectVisitForRole(role, appointmentStart, now = Date.now()) {
  // 19-dic-2026: el gerente corrige sin límite de ventana, igual que el administrador.
  return role === 'admin' || role === 'gerente'
}

export function canEditRegisteredVisitForRole(role, registeredBy, isAppointmentVisit = false) {
  return role === 'admin' || role === 'gerente'
}

export function canCorrectNoShowForRole(role, status) {
  return (role === 'admin' || role === 'gerente') && status === 'inasistencia'
}

// El gerente puede corregir a «Asistió» (el cliente sí llegó). Marcar una
// inasistencia sigue siendo solo del administrador.
// 19-dic-2026 (pedido de Dante): en las citas, el gerente tiene los mismos permisos que el administrador.
export function canCorrectAttendanceForRole(role, targetStatus) {
  return role === 'admin' || role === 'gerente'
}
