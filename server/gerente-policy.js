export const GERENTE_TIME_ZONE = 'America/Mexico_City'
export const DEFAULT_GERENTE_HORA_ABRE = '09:00'
export const DEFAULT_GERENTE_HORA_CIERRA = '19:00'
export const DEFAULT_GERENTE_CHAT_MINUTOS = 60

function validDate(value) {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}

function localParts(value, timeZone = GERENTE_TIME_ZONE) {
  const date = validDate(value)
  if (!date) return null
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type) => parts.find((part) => part.type === type)?.value || ''
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
  }
}

export function mexicoDateKey(value, timeZone = GERENTE_TIME_ZONE) {
  const parts = localParts(value, timeZone)
  if (!parts) return ''
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
}

function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00.000Z`)
  if (!Number.isFinite(date.getTime())) return ''
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function parseClock(value, fallback) {
  const text = String(value || fallback)
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text)
  return match ? { text, minutes: Number(match[1]) * 60 + Number(match[2]) } : parseClock(fallback, fallback)
}

function zonedTimeToDate(dateKey, clock, timeZone = GERENTE_TIME_ZONE) {
  const [year, month, day] = dateKey.split('-').map(Number)
  const [hour, minute] = clock.split(':').map(Number)
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute)
  let candidate = targetAsUtc

  // Resuelve el desplazamiento con Intl; no presupone un UTC-6 fijo.
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = localParts(candidate, timeZone)
    if (!parts) return null
    const representedAsUtc = Date.UTC(
      parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second
    )
    const difference = representedAsUtc - candidate
    const next = targetAsUtc - difference
    if (next === candidate) break
    candidate = next
  }
  return new Date(candidate)
}

export function checkAccessHours(
  now = Date.now(),
  { openAt = DEFAULT_GERENTE_HORA_ABRE, closeAt = DEFAULT_GERENTE_HORA_CIERRA, timeZone = GERENTE_TIME_ZONE } = {},
) {
  const date = validDate(now)
  const open = parseClock(openAt, DEFAULT_GERENTE_HORA_ABRE)
  const close = parseClock(closeAt, DEFAULT_GERENTE_HORA_CIERRA)
  if (!date || open.minutes >= close.minutes) {
    return { open: false, reabreEn: null, abreA: open.text, cierraA: close.text }
  }

  const parts = localParts(date, timeZone)
  const dateKey = mexicoDateKey(date, timeZone)
  const minuteOfDay = parts.hour * 60 + parts.minute
  const isOpen = minuteOfDay >= open.minutes && minuteOfDay < close.minutes
  const reopenDate = minuteOfDay < open.minutes ? dateKey : addDays(dateKey, 1)
  const reopensAt = isOpen ? null : zonedTimeToDate(reopenDate, open.text, timeZone)

  return {
    open: isOpen,
    reabreEn: reopensAt?.toISOString() || null,
    cierraEn: zonedTimeToDate(dateKey, close.text, timeZone)?.toISOString() || null,
    abreA: open.text,
    cierraA: close.text,
    fechaLocal: dateKey,
  }
}

export function agendaRange(now = Date.now(), timeZone = GERENTE_TIME_ZONE) {
  const desde = mexicoDateKey(now, timeZone)
  if (!desde) return { desde: '', hasta: '', zona: timeZone }
  return { desde, hasta: addDays(desde, 7), zona: timeZone }
}

export function isAppointmentInAgenda(inicio, now = Date.now(), timeZone = GERENTE_TIME_ZONE) {
  const dateKey = mexicoDateKey(inicio, timeZone)
  if (!dateKey) return false
  const range = agendaRange(now, timeZone)
  return dateKey >= range.desde && dateKey <= range.hasta
}

export function isManagerAppointmentVisible(cita, now = Date.now(), timeZone = GERENTE_TIME_ZONE) {
  return !['cancelada', 'cancelada_google'].includes(cita?.status_cita)
    && isAppointmentInAgenda(cita?.inicio, now, timeZone)
}

export function chatWindowForCita(inicio, minutes = DEFAULT_GERENTE_CHAT_MINUTOS) {
  const start = validDate(inicio)
  const windowMinutes = Number(minutes)
  if (!start || !Number.isFinite(windowMinutes) || windowMinutes < 0) return null
  const duration = windowMinutes * 60 * 1000
  return {
    desde: new Date(start.getTime() - duration).toISOString(),
    hasta: new Date(start.getTime() + duration).toISOString(),
  }
}

export function findChatEligibleCita({
  citas = [],
  now = Date.now(),
  minutes = DEFAULT_GERENTE_CHAT_MINUTOS,
  timeZone = GERENTE_TIME_ZONE,
} = {}) {
  const instant = validDate(now)
  if (!instant) return null
  const eligible = citas
    .filter((cita) => ['pendiente', 'finalizada'].includes(cita?.status_cita))
    .filter((cita) => mexicoDateKey(cita?.inicio, timeZone) === mexicoDateKey(instant, timeZone))
    .map((cita) => ({ cita, ventana: chatWindowForCita(cita.inicio, minutes) }))
    .filter(({ ventana }) => ventana
      && instant.getTime() >= Date.parse(ventana.desde)
      && instant.getTime() <= Date.parse(ventana.hasta))
    .sort((a, b) => Date.parse(b.ventana.hasta) - Date.parse(a.ventana.hasta))
  return eligible[0] || null
}

export function canChatWithCita(options = {}) {
  return Boolean(findChatEligibleCita(options))
}

export function looksLikePhoneQuery(value) {
  return (String(value ?? '').match(/\d/g) || []).length >= 10
}

export function normalizeNameSearch(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('es-MX')
    .trim()
}
