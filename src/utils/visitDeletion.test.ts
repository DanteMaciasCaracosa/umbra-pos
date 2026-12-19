import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AFTER_TWO_HOURS_DELETE_WARNING,
  confirmAndDeleteVisit,
  isNoShowDueForVisit,
} from './visitDeletion.ts'

const start = Date.parse('2026-11-06T11:00:00-06:00')

test('la confirmación previa a las dos horas advierte que la cita vuelve a pendiente', async () => {
  const prompts: string[] = []
  const requests: boolean[] = []
  const result = await confirmAndDeleteVisit({
    appointmentStart: new Date(start).toISOString(),
    now: start + 60 * 60 * 1000,
    confirm: (message) => { prompts.push(message); return true },
    deleteVisit: async (confirmAfterTwoHours) => { requests.push(confirmAfterTwoHours) },
  })
  assert.equal(result.deleted, true)
  assert.equal(result.confirmedAfterTwoHours, false)
  assert.equal(prompts.length, 1)
  assert.match(prompts[0], /volverá a Pendiente/)
  assert.deepEqual(requests, [false])
})

test('cancelar la alerta posterior a las dos horas no llama al API', async () => {
  let calls = 0
  const result = await confirmAndDeleteVisit({
    appointmentStart: new Date(start).toISOString(),
    now: start + 3 * 60 * 60 * 1000,
    confirm: () => false,
    deleteVisit: async () => { calls += 1 },
  })
  assert.equal(result.deleted, false)
  assert.equal(calls, 0)
})

test('aceptar la alerta posterior a las dos horas envía la confirmación explícita', async () => {
  const prompts: string[] = []
  const requests: boolean[] = []
  const result = await confirmAndDeleteVisit({
    appointmentStart: new Date(start).toISOString(),
    now: start + 3 * 60 * 60 * 1000,
    confirm: (message) => { prompts.push(message); return true },
    deleteVisit: async (confirmAfterTwoHours) => { requests.push(confirmAfterTwoHours) },
  })
  assert.equal(result.deleted, true)
  assert.equal(result.confirmedAfterTwoHours, true)
  assert.equal(prompts[0], AFTER_TWO_HOURS_DELETE_WARNING)
  assert.deepEqual(requests, [true])
})

test('si las dos horas se cumplen mientras aparece el primer diálogo, pide confirmación antes de reintentar', async () => {
  const prompts: string[] = []
  const requests: boolean[] = []
  const result = await confirmAndDeleteVisit({
    appointmentStart: new Date(start).toISOString(),
    now: start + 2 * 60 * 60 * 1000 - 1,
    confirm: (message) => { prompts.push(message); return true },
    deleteVisit: async (confirmAfterTwoHours) => {
      requests.push(confirmAfterTwoHours)
      if (!confirmAfterTwoHours) {
        throw Object.assign(new Error('confirmación requerida'), {confirmationRequired: true})
      }
    },
  })
  assert.equal(result.deleted, true)
  assert.deepEqual(requests, [false, true])
  assert.equal(prompts.length, 2)
  assert.equal(prompts[1], AFTER_TWO_HOURS_DELETE_WARNING)
})

test('el límite se activa exactamente dos horas después de la cita', () => {
  const appointmentStart = new Date(start).toISOString()
  assert.equal(isNoShowDueForVisit(appointmentStart, start + 2 * 60 * 60 * 1000 - 1), false)
  assert.equal(isNoShowDueForVisit(appointmentStart, start + 2 * 60 * 60 * 1000), true)
})
