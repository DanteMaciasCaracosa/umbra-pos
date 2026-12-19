import {
  isPrivateManagerField, maskDigitRuns, sanitizeManagerOutput, sanitizeManagerText,
} from './sanitize-output.js'

const HIDDEN_MARK = 'número oculto]'

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// El panel del gerente no recibe algunos campos y otros le llegan tapados. Al
// guardar, en todo eso manda lo que ya está guardado: se recupera, no se pierde.
function restoreHidden(previous, incoming) {
  if (previous === undefined || previous === null) return incoming
  if (Array.isArray(previous) && Array.isArray(incoming)) {
    return incoming.map((item, index) => {
      if (!isRecord(item) || item.id === undefined) return restoreHidden(previous[index], item)
      return restoreHidden(previous.find((old) => old?.id === item.id), item)
    })
  }
  if (isRecord(previous) && isRecord(incoming)) {
    const result = Object.fromEntries(Object.entries(previous).filter(([key]) => isPrivateManagerField(key)))
    for (const [key, value] of Object.entries(incoming)) result[key] = restoreHidden(previous[key], value)
    return result
  }
  const wasHidden = typeof incoming === 'string' && incoming.includes(HIDDEN_MARK)
    && (incoming === maskDigitRuns(previous) || incoming === sanitizeManagerText(previous))
  return wasHidden ? previous : incoming
}

// Empareja cada venta guardada con la que manda el panel. Las copias con el ID
// tapado (memoria de una versión anterior) se reconocen y no se duplican.
function matchTickets(previousTickets, incomingTickets) {
  const pending = [...incomingTickets]
  const take = (test) => {
    const index = pending.findIndex(test)
    return index < 0 ? undefined : pending.splice(index, 1)[0]
  }
  const hasHiddenId = (item) => String(item?.id).includes(HIDDEN_MARK)
  const isCopyOf = (item, ticket) => hasHiddenId(item) && (item.id === maskDigitRuns(ticket.id)
    || Boolean(item.timestamp) && item.timestamp === ticket.timestamp && item.total === ticket.total)

  const matched = previousTickets.map((ticket) => take((item) => item.id === ticket.id))
  previousTickets.forEach((ticket, index) => {
    if (matched[index]) return
    const copy = take((item) => isCopyOf(item, ticket))
    if (copy) matched[index] = { ...copy, id: ticket.id }
  })
  const added = pending.filter((item) => !previousTickets.some((ticket) => isCopyOf(item, ticket)))
  return { matched, added }
}

export function stripBarberAssignment(ticket) {
  const unassignedTicket = { ...ticket }
  delete unassignedTicket.barberId
  delete unassignedTicket.barberAssignmentHidden
  return unassignedTicket
}

export function stripBarberAssignmentsFromPosState(state = {}) {
  return Object.fromEntries(Object.entries(state).map(([date, record]) => [date, {
    ...record,
    tickets: (Array.isArray(record?.tickets) ? record.tickets : []).map(stripBarberAssignment),
  }]))
}

export function preserveMissingBarberMetadata(previousState = {}, incomingState = {}) {
  const nextState = { ...incomingState }
  for (const [date, record] of Object.entries(incomingState || {})) {
    const previous = previousState?.[date]
    if (!previous || !record || typeof record !== 'object') continue
    const nextRecord = { ...record }
    if (nextRecord.barberSelectionDefault === undefined && Array.isArray(previous.barberSelectionDefault)) {
      nextRecord.barberSelectionDefault = previous.barberSelectionDefault
    }
    const incomingTickets = Array.isArray(record.tickets) ? record.tickets : previous.tickets
    nextRecord.tickets = (Array.isArray(incomingTickets) ? incomingTickets : []).map((ticket) => {
      const oldTicket = (Array.isArray(previous.tickets) ? previous.tickets : [])
        .find((item) => String(item.id) === String(ticket.id))
      if (!oldTicket || ticket.participatingBarbers !== undefined
          || !Array.isArray(oldTicket.participatingBarbers)) return ticket
      return { ...ticket, participatingBarbers: oldTicket.participatingBarbers }
    })
    nextState[date] = nextRecord
  }
  return nextState
}

export function removeTicketsByIdFromPosState(state = {}, ticketIds = new Set()) {
  const ids = ticketIds instanceof Set ? ticketIds : new Set(ticketIds)
  return Object.fromEntries(Object.entries(state).map(([date, record]) => [date, {
    ...record,
    tickets: (Array.isArray(record?.tickets) ? record.tickets : [])
      .filter((ticket) => !ids.has(String(ticket.id))),
  }]))
}

export function redactPosStateForManager(state = {}) {
  const redacted = sanitizeManagerOutput(stripBarberAssignmentsFromPosState(state))
  return Object.fromEntries(Object.entries(redacted).map(([date, record]) => [date, {
    ...record,
    expenses: [],
  }]))
}

export function mergeManagerPosState(previousState = {}, incomingState = {}) {
  const merged = {}

  // Los gastos vienen de la base, no del panel. Sanearlos aquí alteraría sus IDs.
  for (const [date, incoming] of Object.entries(sanitizeManagerOutput(incomingState))) {
    if (!previousState[date]) {
      merged[date] = {
        ...incoming,
        expenses: [],
        tickets: (Array.isArray(incoming?.tickets) ? incoming.tickets : []).map(stripBarberAssignment),
      }
      continue
    }
    const previous = previousState[date]
    const previousTickets = Array.isArray(previous?.tickets) ? previous.tickets : []
    const { matched, added } = matchTickets(previousTickets, Array.isArray(incoming?.tickets) ? incoming.tickets : [])
    const tickets = previousTickets.map((ticket, index) => stripBarberAssignment(
      matched[index] ? restoreHidden(ticket, matched[index]) : ticket))
    for (const ticket of added) tickets.push(stripBarberAssignment(ticket))
    const { tickets: ignoredTickets, expenses: ignoredExpenses, ...fields } = incoming || {}
    merged[date] = {
      ...previous,
      ...restoreHidden(previous, fields),
      expenses: previous?.expenses || [],
      tickets,
    }
  }

  for (const [date, previous] of Object.entries(previousState)) {
    if (Object.prototype.hasOwnProperty.call(merged, date)) continue
    merged[date] = previous
  }

  return merged
}

export function isPosStateResetEpochCurrent(expectedEpoch, currentEpoch) {
  const current = Number(currentEpoch)
  if (!Number.isSafeInteger(current) || current < 0) return false
  if (expectedEpoch === undefined || expectedEpoch === null || expectedEpoch === '') return current === 0
  const expected = Number(expectedEpoch)
  return Number.isSafeInteger(expected) && expected === current
}
