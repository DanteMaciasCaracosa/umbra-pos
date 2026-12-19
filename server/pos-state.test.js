import test from 'node:test'
import { sanitizeManagerOutput } from './sanitize-output.js'
import assert from 'node:assert/strict'
import {
  mergeManagerPosState,
  preserveMissingBarberMetadata,
  redactPosStateForManager,
  removeTicketsByIdFromPosState,
  stripBarberAssignmentsFromPosState,
  isPosStateResetEpochCurrent,
} from './pos-state.js'

test('los tickets ocultan asignación individual heredada pero conservan participantes de servicio', () => {
  const original = {
    '2026-10-12': {
      expenses: [{ id: 'e1', amount: 500 }],
      tickets: [
        { id: 't1', barberId: 'Sebastián', participatingBarbers: ['Sebastián', 'Ángel'], items: [{ serviceId: 'corte', quantity: 1 }] },
        { id: 't2', barberAssignmentHidden: true, items: [{ serviceId: 'barba', quantity: 1 }] },
      ],
    },
  }
  const visible = redactPosStateForManager(original)

  assert.deepEqual(visible['2026-10-12'].expenses, [])
  for (const ticket of visible['2026-10-12'].tickets) {
    assert.equal(ticket.barberId, undefined)
    assert.equal(ticket.barberAssignmentHidden, undefined)
  }
  assert.equal(original['2026-10-12'].tickets[0].barberId, 'Sebastián', 'la lectura no modifica el estado original')
  assert.deepEqual(visible['2026-10-12'].tickets[0].participatingBarbers, ['Sebastián', 'Ángel'])

  const cleaned = stripBarberAssignmentsFromPosState(original)
  assert.equal(cleaned['2026-10-12'].tickets[0].barberId, undefined)
  assert.equal(cleaned['2026-10-12'].tickets[1].barberAssignmentHidden, undefined)
})

test('el estado del gerente oculta teléfonos en campos y textos de tickets sin alterar la fuente', () => {
  const original = {
    '2026-12-17': {
      expenses: [],
      tickets: [{
        id: 'ticket-1',
        clientPhone: '+52 443 123 4567',
        clientName: 'Nombre registrado de prueba',
        notes: 'Contacto: 4421234567',
      }],
    },
  }
  const visible = redactPosStateForManager(original)
  assert.equal(visible['2026-12-17'].tickets[0].clientPhone, undefined)
  assert.equal(visible['2026-12-17'].tickets[0].clientName, undefined)
  assert.equal(visible['2026-12-17'].tickets[0].notes, 'Contacto: [número oculto]')
  assert.equal(original['2026-12-17'].tickets[0].clientPhone, '+52 443 123 4567')
})

test('una sincronización de pestaña antigua preserva participantes y predeterminado del día', () => {
  const previous = {
    '2026-10-12': {
      barberSelectionDefault: ['Sebastián', 'David'],
      tickets: [{id:'t1', items:[{serviceId:'corte',quantity:1}], participatingBarbers:['Sebastián','David']}],
    },
  }
  const incoming = {
    '2026-10-12': {tickets:[{id:'t1',items:[{serviceId:'corte',quantity:2}]}]},
  }
  assert.deepEqual(preserveMissingBarberMetadata(previous, incoming), {
    '2026-10-12': {
      barberSelectionDefault: ['Sebastián', 'David'],
      tickets: [{id:'t1',items:[{serviceId:'corte',quantity:2}],participatingBarbers:['Sebastián','David']}],
    },
  })
})

test('el gerente no puede borrar tickets vía PUT ni modificar gastos', () => {
  const previous = {
    '2026-10-12': {
      expenses: [{ id: 'e1', amount: 500 }],
      tickets: [
        { id: 't1', barberId: 'Sebastián', items: [{ serviceId: 'corte', quantity: 1 }] },
        { id: 't2', items: [{ serviceId: 'barba', quantity: 1 }] },
      ],
    },
  }
  const incoming = {
    '2026-10-12': {
      expenses: [],
      tickets: [
        {
          id: 't1',
          barberId: 'Ángel',
          clientName: 'Nombre personal de prueba',
          items: [{ serviceId: 'corte', quantity: 2 }],
        },
      ],
    },
    '2026-10-13': {
      expenses: [{ id: 'forged-expense', amount: 900 }],
      tickets: [{ id: 't3', barberId: 'David', items: [{ serviceId: 'barba', quantity: 1 }] }],
    },
  }
  const merged = mergeManagerPosState(previous, incoming)

  assert.deepEqual(merged['2026-10-12'].expenses, previous['2026-10-12'].expenses)
  assert.deepEqual(merged['2026-10-12'].tickets.map((ticket) => ticket.id), ['t1', 't2'])
  assert.equal(merged['2026-10-12'].tickets[0].items[0].quantity, 2)
  assert.equal(merged['2026-10-12'].tickets[0].barberId, undefined)
  assert.equal(merged['2026-10-12'].tickets[0].clientName, undefined)
  assert.equal(merged['2026-10-12'].tickets[1].barberId, undefined)
  assert.deepEqual(merged['2026-10-13'].expenses, [])
  assert.equal(merged['2026-10-13'].tickets[0].barberId, undefined)
  assert.equal(merged['2026-10-13'].tickets[0].clientPhone, undefined)
  assert.deepEqual(mergeManagerPosState(previous, {})['2026-10-12'].tickets.map((ticket) => ticket.id), ['t1', 't2'])
})

test('guardar como gerente conserva los IDs largos de gastos sin exponerlos en su panel', () => {
  const fecha = '2026-12-18'
  const expenses = [
    { id: 'gasto-1690000000001', amount: 100 },
    { id: 'gasto-1690000000002', amount: 200 },
  ]
  const anterior = { [fecha]: { expenses, tickets: [] } }
  const vista = redactPosStateForManager(anterior)
  assert.deepEqual(vista[fecha].expenses, [])
  const guardado = mergeManagerPosState(anterior, vista)
  assert.deepEqual(guardado[fecha].expenses, expenses)
  assert.deepEqual(redactPosStateForManager(guardado)[fecha].expenses, [])
})

test('un ticket anulado no puede reaparecer desde un estado viejo del gerente', () => {
  const state = {
    '2026-10-12': { tickets: [{ id: 't1' }, { id: 't2' }], expenses: [] },
  }
  const filtered = removeTicketsByIdFromPosState(state, new Set(['t1']))
  assert.deepEqual(filtered['2026-10-12'].tickets.map((ticket) => ticket.id), ['t2'])
  assert.deepEqual(state['2026-10-12'].tickets.map((ticket) => ticket.id), ['t1', 't2'])
})

test('las cargas pendientes de antes de un reset no pueden volver a guardar datos', () => {
  assert.equal(isPosStateResetEpochCurrent(undefined, 0), true)
  assert.equal(isPosStateResetEpochCurrent('2', 2), true)
  assert.equal(isPosStateResetEpochCurrent('1', 2), false)
  assert.equal(isPosStateResetEpochCurrent(undefined, 1), false)
  assert.equal(isPosStateResetEpochCurrent('invalid', 0), false)
})

// Un UUID con 10 o más dígitos seguidos se confundía con un teléfono.
const UUID_CON_DIGITOS = '3f2a9c1e-7b4d-4a10-9234-567812345678'
const ventaGuardada = () => ({
  id: UUID_CON_DIGITOS,
  date: '2026-12-18',
  timestamp: '2026-12-18T23:00:00.000Z',
  clientName: 'Nombre de prueba',
  clientPhone: '+521 443 000 0000',
  notes: 'Llamar al 4430000000',
  createdAt: 1766000000000,
  agenda: '2026-12-18 17:00',
  items: [{ serviceId: 'corte', quantity: 1 }],
  total: 180,
})
const estadoGuardado = () => ({ '2026-12-18': { expenses: [], tickets: [ventaGuardada()] } })
// Lo que hace el recorrido real: GET filtrado → navegador → filtro del cuerpo → guardar.
const idaYVuelta = (previo) => mergeManagerPosState(
  previo, sanitizeManagerOutput(JSON.parse(JSON.stringify(redactPosStateForManager(previo)))))

test('el filtro del gerente no toca IDs, fechas ni marcas de tiempo, pero sí los teléfonos', () => {
  const visible = redactPosStateForManager(estadoGuardado())['2026-12-18'].tickets[0]
  assert.equal(visible.id, UUID_CON_DIGITOS)
  assert.equal(visible.createdAt, 1766000000000)
  assert.equal(visible.agenda, '2026-12-18 17:00')
  assert.equal(visible.notes, 'Llamar al [número oculto]')
  assert.equal(visible.clientPhone, undefined)
  assert.equal(sanitizeManagerOutput({ id: '5214430000000' }).id, '[número oculto]')
})

test('guardar como gerente no duplica ventas ni borra lo que el gerente no ve', () => {
  const previo = estadoGuardado()
  const dos = idaYVuelta(idaYVuelta(previo))
  assert.deepEqual(dos['2026-12-18'].tickets, previo['2026-12-18'].tickets)
})

test('una copia en memoria con el ID tapado no crea otra venta', () => {
  const previo = estadoGuardado()
  const copiaVieja = { ...ventaGuardada(), id: '3f2a9c1e-7b4d-4a[número oculto]', createdAt: '[número oculto]',
    notes: 'Llamar al [número oculto]' }
  delete copiaVieja.clientName
  delete copiaVieja.clientPhone
  for (const tickets of [[copiaVieja], [ventaGuardada(), copiaVieja]]) {
    const guardado = mergeManagerPosState(previo, { '2026-12-18': { tickets } })
    assert.deepEqual(guardado['2026-12-18'].tickets, previo['2026-12-18'].tickets)
  }
})

test('una venta nueva del gerente sí se agrega y sus cambios se respetan', () => {
  const previo = estadoGuardado()
  const vista = JSON.parse(JSON.stringify(redactPosStateForManager(previo)))
  vista['2026-12-18'].tickets[0].total = 260
  vista['2026-12-18'].tickets.push({ id: 'venta-nueva', date: '2026-12-18', timestamp: '2026-12-18T23:30:00.000Z',
    items: [], total: 80 })
  const tickets = mergeManagerPosState(previo, vista)['2026-12-18'].tickets
  assert.deepEqual(tickets.map((t) => [t.id, t.total]), [[UUID_CON_DIGITOS, 260], ['venta-nueva', 80]])
  assert.equal(tickets[0].clientPhone, '+521 443 000 0000')
  assert.equal(tickets[0].notes, 'Llamar al 4430000000')
})
