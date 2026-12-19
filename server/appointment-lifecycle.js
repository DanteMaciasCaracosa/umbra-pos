import { isNoShowDue } from './attendance-window.js'

export function canCancelAppointment({status, appointmentStart, now = Date.now()}) {
  return status === 'pendiente' && !isNoShowDue(appointmentStart, now)
}

export function buildCalendarCancellationRequest(cita) {
  const citaId = String(cita?.id || '').trim()
  const googleEventId = String(cita?.google_event_id || '').trim()
  const start = new Date(cita?.inicio)
  if (!/^\d+$/.test(citaId) || !googleEventId || !Number.isFinite(start.getTime())) return null
  return {
    action: 'delete',
    CitaId: citaId,
    GoogleEventId: googleEventId,
    Fecha: start.toISOString(),
    Telefono: String(cita.cliente_telefono || ''),
  }
}

export function shouldProcessNoShowCandidate({
  status,
  hasActiveVisit = false,
  hasAnyVisit = false,
  hasVoidedVisit = false,
  withinCutover = false,
  explicitlyUndoneToday = false,
}) {
  if (!['pendiente', 'finalizada'].includes(status) || hasActiveVisit) return false
  // A finalized appointment without a POS ticket is not proof of absence.
  // Only an explicitly undone visit can make it eligible for a no-show.
  if (status === 'finalizada') return hasAnyVisit && hasVoidedVisit && explicitlyUndoneToday
  return withinCutover || explicitlyUndoneToday
}

export function pendingNoShowMessages({
  inasistenciaSentAt,
  banRequired,
  banSentAt,
  cancelledAt,
  inasistenciaDeliveryStatus,
  banDeliveryStatus,
}) {
  if (cancelledAt) return []
  const pending = []
  if (!inasistenciaSentAt
      && !['sending', 'sent', 'unknown'].includes(inasistenciaDeliveryStatus)) {
    pending.push('inasistencia')
  }
  if (banRequired && !inasistenciaSentAt
      && ['sending', 'unknown'].includes(inasistenciaDeliveryStatus)) {
    return pending
  }
  if (banRequired && !banSentAt
      && !['sending', 'sent', 'unknown'].includes(banDeliveryStatus)) {
    pending.push('automatic_ban')
  }
  return pending
}

export const NO_SHOW_APPEAL_WINDOW_MS = 24 * 60 * 60 * 1000

export function noShowAppealWindow({appointmentStart, now = Date.now()}) {
  const start = new Date(appointmentStart).getTime()
  const current = typeof now === 'number' ? now : new Date(now).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(current)) {
    return {eligible: false, reason: 'invalid_time', deadline: null}
  }
  const deadlineMs = start + NO_SHOW_APPEAL_WINDOW_MS
  return {
    eligible: current <= deadlineMs,
    reason: current <= deadlineMs ? null : 'appeal_expired',
    deadline: new Date(deadlineMs).toISOString(),
  }
}

function isDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function addDateKeyDays(dateKey, days) {
  if (!isDateKey(dateKey) || !Number.isInteger(days)) return ''
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

// El historial no tiene límite hacia atrás; únicamente se restringen las fechas
// futuras al horizonte de reserva del chatbot.
export function canQueryAppointmentDate(dateKey, todayKey) {
  return isDateKey(dateKey) && isDateKey(todayKey)
    && dateKey <= addDateKeyDays(todayKey, 7)
}

export function noShowTemplateVariables({appointmentStart, customerName, inasistencias}) {
  const date = new Date(appointmentStart)
  if (!Number.isFinite(date.getTime())) throw new TypeError('La fecha de la cita no es válida.')
  const currentNoShows = Number(inasistencias)
  if (!Number.isSafeInteger(currentNoShows) || currentNoShows < 0) {
    throw new TypeError('El contador actual de inasistencias no es válido.')
  }
  const parts = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City', day: 'numeric', month: 'long', year: 'numeric',
  }).formatToParts(date)
  const get = (type) => parts.find((part) => part.type === type)?.value || ''
  const hour = date.toLocaleTimeString('es-MX', {
    timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit', hour12: true,
  }).replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b([ap])\.\s*m\./i, (_match, period) => `${period.toLowerCase()}. m.`)
  return {
    nombre: String(customerName || '').trim() || 'Cliente',
    dia: get('day'),
    mes: get('month'),
    anio: get('year'),
    hora: hour,
    inasistencias: String(currentNoShows),
  }
}
