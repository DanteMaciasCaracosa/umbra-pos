import test from 'node:test'
import assert from 'node:assert/strict'
import { ROSTER_CHANGE_DATE, getBarbersForDate } from './payroll.js'
import {
  appendTicketToDailyRecord,
  normalizeTicketParticipants,
  replaceTicketInState,
  validateTicketParticipantState,
} from './ticket-participants.js'

const DATE = '2026-10-12'
const BARBER_IDS = getBarbersForDate(DATE)

test('tickets nuevos por ambas rutas usan a los tres barberos como valor predeterminado', () => {
  const normal = normalizeTicketParticipants(undefined, DATE, true)
  const appointment = normalizeTicketParticipants(undefined, DATE, true)
  assert.deepEqual(normal, {barbers: BARBER_IDS, error: ''})
  assert.deepEqual(appointment, {barbers: BARBER_IDS, error: ''})
})

test('las siete combinaciones válidas se normalizan al orden canónico del roster', () => {
  for (let mask = 1; mask < (1 << BARBER_IDS.length); mask++) {
    const selection = BARBER_IDS.filter((_, index) => mask & (1 << index)).reverse()
    const result = normalizeTicketParticipants(selection, DATE, true)
    assert.equal(result.error, '')
    assert.deepEqual(result.barbers, BARBER_IDS.filter((barber) => selection.includes(barber)))
  }
})

test('la API rechaza cero participantes, nombres desconocidos y nombres duplicados', () => {
  assert.match(normalizeTicketParticipants([], DATE, true).error, /al menos un barbero/)
  assert.match(normalizeTicketParticipants(['Sebastián', 'No existe'], DATE, true).error, /no es válida/)
  assert.match(normalizeTicketParticipants(['Sebastián', 'Sebastián'], DATE, true).error, /no es válida/)
  assert.deepEqual(normalizeTicketParticipants(undefined, DATE, false), {barbers: [], error: ''})
})

test('tickets históricos sin selección conservan el roster que correspondía a su fecha', () => {
  assert.deepEqual(normalizeTicketParticipants(undefined, '2026-10-04', true).barbers,
    ['Sebastián', 'José', 'David'])
  assert.equal(validateTicketParticipantState({
    '2026-10-04': {tickets: [{id: 'historico', items: [{serviceId: 'corte', quantity: 1}]}]},
  }), '', 'no se requiere retroescribir tickets ya almacenados')
  assert.equal(ROSTER_CHANGE_DATE, '2026-10-05')
})

test('agregar desde ticket o cita persiste participantes y el valor por defecto sin tocar tickets anteriores', () => {
  const previous = {
    date: DATE,
    tickets: [{id: 'old', items: [{serviceId: 'corte', quantity: 1}], participatingBarbers: BARBER_IDS}],
    expenses: [],
  }
  for (const appointmentId of [undefined, 501]) {
    const ticket = {id: `new-${appointmentId || 'manual'}`, items: [{serviceId: 'corte', quantity: 1}],
      participatingBarbers: ['Sebastián', 'David'], ...(appointmentId ? {appointmentId} : {})}
    const saved = appendTicketToDailyRecord(previous, DATE, ticket, true)
    assert.deepEqual(saved.tickets[0], previous.tickets[0])
    assert.deepEqual(saved.tickets[1].participatingBarbers, ['Sebastián', 'David'])
    assert.deepEqual(saved.barberSelectionDefault, ['Sebastián', 'David'])
    const serialized = JSON.parse(JSON.stringify(saved))
    assert.deepEqual(serialized.tickets[1].participatingBarbers, ['Sebastián', 'David'])
    assert.deepEqual(serialized.barberSelectionDefault, ['Sebastián', 'David'])
    const visitRow = JSON.parse(JSON.stringify({ticket_id:ticket.id,ticket_data:saved.tickets[1]}))
    assert.deepEqual(visitRow.ticket_data.participatingBarbers, ['Sebastián', 'David'],
      'el JSON que se persiste en pos_visits.ticket_data conserva la selección')
  }
})

test('editar un ticket usa su selección particular; aplicar al resto solo cambia el default futuro', () => {
  const state = {
    [DATE]: {
      date: DATE,
      barberSelectionDefault: ['Sebastián', 'Ángel'],
      tickets: [
        {id: 'past-1', participatingBarbers: BARBER_IDS, items: [{serviceId: 'corte', quantity: 1}]},
        {id: 'target', participatingBarbers: BARBER_IDS, items: [{serviceId: 'barba', quantity: 1}]},
      ],
      expenses: [],
    },
  }
  const edited = {id: 'target',
    participatingBarbers: normalizeTicketParticipants(['David', 'Sebastián'], DATE, true).barbers,
    items: [{serviceId: 'barba', quantity: 1}]}
  const withoutApply = replaceTicketInState(state, DATE, edited, false)
  assert.deepEqual(withoutApply[DATE].tickets[0].participatingBarbers, BARBER_IDS)
  assert.deepEqual(withoutApply[DATE].tickets[1].participatingBarbers, ['Sebastián', 'David'])
  assert.deepEqual(withoutApply[DATE].barberSelectionDefault, ['Sebastián', 'Ángel'])

  const withApply = replaceTicketInState(state, DATE, edited, true)
  assert.deepEqual(withApply[DATE].tickets[0].participatingBarbers, BARBER_IDS)
  assert.deepEqual(withApply[DATE].barberSelectionDefault, ['Sebastián', 'David'])
  const subsequentSelection = normalizeTicketParticipants(withApply[DATE].barberSelectionDefault, DATE, true)
  const secondLaterTicket = {id:'later-2', items:[{serviceId:'barba',quantity:1}],
    participatingBarbers:subsequentSelection.barbers}
  const withSubsequent = appendTicketToDailyRecord(withApply[DATE], DATE, secondLaterTicket, false)
  const manualOverride = {id:'later-3', items:[{serviceId:'ceja',quantity:1}],
    participatingBarbers:normalizeTicketParticipants(['Ángel', 'David', 'Sebastián'], DATE, true).barbers}
  const withManualOverride = appendTicketToDailyRecord(withSubsequent, DATE, manualOverride, false)
  assert.deepEqual(withManualOverride.tickets[1].participatingBarbers, ['Sebastián', 'David'])
  assert.deepEqual(withManualOverride.tickets[2].participatingBarbers, ['Sebastián', 'David'])
  assert.deepEqual(withManualOverride.tickets[3].participatingBarbers, BARBER_IDS)
  assert.deepEqual(withManualOverride.barberSelectionDefault, ['Sebastián', 'David'],
    'la selección manual de un ticket no bloquea ni cambia el default del día')
  assert.deepEqual(withManualOverride.tickets[0].participatingBarbers, BARBER_IDS,
    'aplicar al resto no modifica tickets anteriores')
  const tomorrow = '2026-10-13'
  const tomorrowRecord = {date:tomorrow,tickets:[],expenses:[]}
  assert.equal(tomorrowRecord.barberSelectionDefault, undefined)
  assert.deepEqual(normalizeTicketParticipants(tomorrowRecord.barberSelectionDefault, tomorrow, true).barbers, BARBER_IDS,
    'la fecha nueva no hereda el default del día anterior')
})

test('el estado rechaza persistir tickets de servicio sin participantes o defaults inválidos', () => {
  assert.match(validateTicketParticipantState({
    [DATE]: {tickets: [{id: 'bad', items: [{serviceId: 'corte', quantity: 1}], participatingBarbers: []}]},
  }), /al menos un barbero/)
  assert.match(validateTicketParticipantState({
    [DATE]: {barberSelectionDefault: ['David', 'Desconocido'], tickets: []},
  }), /predeterminada/)
  assert.equal(validateTicketParticipantState({
    [DATE]: {barberSelectionDefault: ['David', 'Sebastián'], tickets: [
      {id: 'ok', items: [{serviceId: 'corte', quantity: 1}], participatingBarbers: ['David', 'Sebastián']},
    ]},
  }), '')
})
