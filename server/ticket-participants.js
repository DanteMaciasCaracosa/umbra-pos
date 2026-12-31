import { getBarbersForDate, getDefaultBarbersForDate } from './payroll.js'

export function normalizeTicketParticipants(value, date, hasServices, fallback) {
  if (!hasServices) return { barbers: [], error: '' }
  const roster = getBarbersForDate(date)
  const selection = value === undefined ? (fallback ?? getDefaultBarbersForDate(date)) : value
  if (!Array.isArray(selection) || selection.length === 0) {
    return { barbers: [], error: 'Selecciona al menos un barbero para los servicios.' }
  }
  const unique = new Set(selection)
  if (unique.size !== selection.length || selection.some((barber) => !roster.includes(barber))) {
    return { barbers: [], error: 'La selección de barberos no es válida para la fecha del ticket.' }
  }
  return { barbers: roster.filter((barber) => unique.has(barber)), error: '' }
}

export function validateTicketParticipantState(state) {
  for (const [date, record] of Object.entries(state || {})) {
    const roster = getBarbersForDate(date)
    if (record?.barberSelectionDefault !== undefined) {
      const defaults = record.barberSelectionDefault
      if (!Array.isArray(defaults) || !defaults.length || new Set(defaults).size !== defaults.length
          || defaults.some((barber) => !roster.includes(barber))) {
        return 'La selección predeterminada de barberos para el día no es válida.'
      }
    }
    for (const ticket of Array.isArray(record?.tickets) ? record.tickets : []) {
      if (!Array.isArray(ticket?.items) || !ticket.items.length || ticket.participatingBarbers === undefined) continue
      const participants = normalizeTicketParticipants(ticket.participatingBarbers, date, true)
      if (participants.error) return participants.error
    }
  }
  return ''
}

export function appendTicketToDailyRecord(previousRecord, date, ticket, applyBarberSelectionToDay = false) {
  const barbers = Array.isArray(ticket.participatingBarbers) ? [...ticket.participatingBarbers] : []
  return {
    ...previousRecord,
    date,
    tickets: [...(Array.isArray(previousRecord?.tickets) ? previousRecord.tickets : []),
      {...ticket, participatingBarbers: barbers}],
    ...(applyBarberSelectionToDay ? {barberSelectionDefault: barbers} : {}),
  }
}

export function replaceTicketInState(state, date, updatedTicket, applyBarberSelectionToDay = false) {
  const currentRecord = state?.[date]
  if (!currentRecord) return state
  const barbers = Array.isArray(updatedTicket.participatingBarbers)
    ? [...updatedTicket.participatingBarbers] : []
  return {
    ...state,
    [date]: {
      ...currentRecord,
      tickets: (Array.isArray(currentRecord.tickets) ? currentRecord.tickets : []).map((ticket) => (
        String(ticket.id) === String(updatedTicket.id)
          ? {...updatedTicket, participatingBarbers: barbers}
          : ticket
      )),
      ...(applyBarberSelectionToDay ? {barberSelectionDefault: barbers} : {}),
    },
  }
}
