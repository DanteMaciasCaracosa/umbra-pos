import test from 'node:test'
import assert from 'node:assert/strict'
import {
  agendaRange,
  canChatWithCita,
  checkAccessHours,
  chatWindowForCita,
  findChatEligibleCita,
  isAppointmentInAgenda,
  isManagerAppointmentVisible,
  looksLikePhoneQuery,
  mexicoDateKey,
  normalizeNameSearch,
} from './gerente-policy.js'

const local = (day, time) => Date.parse(`${day}T${time}:00-06:00`)

test('el horario abre a las 09:00 y cierra de forma estricta a las 19:00', () => {
  assert.equal(checkAccessHours(local('2026-12-17', '08:59')).open, false)
  assert.equal(checkAccessHours(local('2026-12-17', '09:00')).open, true)
  assert.equal(checkAccessHours(local('2026-12-17', '18:59')).open, true)
  assert.equal(checkAccessHours(local('2026-12-17', '19:00')).open, false)
  assert.equal(checkAccessHours(local('2026-12-17', '08:59')).reabreEn, '2026-12-17T15:00:00.000Z')
  assert.equal(checkAccessHours(local('2026-12-17', '19:00')).reabreEn, '2026-12-18T15:00:00.000Z')
})

test('el horario aplica límites exactos por segundo en Morelia', () => {
  assert.equal(checkAccessHours(Date.parse('2026-12-17T08:59:59-06:00')).open, false)
  assert.equal(checkAccessHours(Date.parse('2026-12-17T09:00:00-06:00')).open, true)
  assert.equal(checkAccessHours(Date.parse('2026-12-17T18:59:59-06:00')).open, true)
  assert.equal(checkAccessHours(Date.parse('2026-12-17T19:00:00-06:00')).open, false)
  assert.equal(checkAccessHours(Date.parse('2026-12-17T09:00:00-06:00'), {
    timeZone: 'America/Mexico_City',
  }).open, true)
})

test('calcula horario y agenda en America/Mexico_City, aunque UTC ya cambió de día', () => {
  const now = Date.parse('2026-12-18T00:30:00.000Z')
  assert.equal(mexicoDateKey(now), '2026-12-17')
  assert.equal(checkAccessHours(now).open, true)
  assert.deepEqual(agendaRange(now), {
    desde: '2026-12-17', hasta: '2026-12-24', zona: 'America/Mexico_City',
  })
})

test('la agenda del gerente incluye hoy y hoy más siete días, no fechas adyacentes', () => {
  const now = local('2026-12-17', '10:00')
  assert.equal(isAppointmentInAgenda(local('2026-12-16', '10:00'), now), false)
  assert.equal(isAppointmentInAgenda(local('2026-12-17', '10:00'), now), true)
  assert.equal(isAppointmentInAgenda(local('2026-12-24', '10:00'), now), true)
  assert.equal(isAppointmentInAgenda(local('2026-12-25', '10:00'), now), false)
})

test('la consulta por ID del gerente no expone citas canceladas que no aparecen en la agenda', () => {
  const now = local('2026-12-17', '10:00')
  const inicio = new Date(now).toISOString()
  assert.equal(isManagerAppointmentVisible({ inicio, status_cita: 'pendiente' }, now), true)
  assert.equal(isManagerAppointmentVisible({ inicio, status_cita: 'cancelada' }, now), false)
  assert.equal(isManagerAppointmentVisible({ inicio, status_cita: 'cancelada_google' }, now), false)
})

test('la ventana del chat usa ambos bordes inclusivos de ±60 minutos', () => {
  const inicio = local('2026-12-17', '17:00')
  const citas = [{ id: 17, inicio: new Date(inicio).toISOString(), status_cita: 'pendiente' }]
  assert.equal(canChatWithCita({ citas, now: inicio - 60 * 60 * 1000 - 1 }), false)
  assert.equal(canChatWithCita({ citas, now: inicio - 60 * 60 * 1000 }), true)
  assert.equal(canChatWithCita({ citas, now: inicio + 60 * 60 * 1000 }), true)
  assert.equal(canChatWithCita({ citas, now: inicio + 60 * 60 * 1000 + 1 }), false)
  assert.deepEqual(chatWindowForCita(new Date(inicio).toISOString()), {
    desde: new Date(inicio - 60 * 60 * 1000).toISOString(),
    hasta: new Date(inicio + 60 * 60 * 1000).toISOString(),
  })
})

test('el chat excluye fechas distintas, canceladas e inasistencias y acepta finalizadas', () => {
  const now = local('2026-12-17', '17:00')
  const inicio = new Date(now).toISOString()
  for (const status_cita of ['cancelada', 'cancelada_google', 'inasistencia']) {
    assert.equal(canChatWithCita({ citas: [{ inicio, status_cita }], now }), false)
  }
  assert.equal(canChatWithCita({
    citas: [{ inicio: new Date(local('2026-12-16', '17:00')).toISOString(), status_cita: 'pendiente' }],
    now,
  }), false)
  assert.equal(canChatWithCita({ citas: [{ inicio, status_cita: 'finalizada' }], now }), true)
})

test('si hay dos citas, cualquiera que esté dentro de su ventana habilita el chat', () => {
  const now = local('2026-12-17', '17:30')
  const result = findChatEligibleCita({
    now,
    citas: [
      { id: 1, inicio: new Date(local('2026-12-17', '15:00')).toISOString(), status_cita: 'pendiente' },
      { id: 2, inicio: new Date(local('2026-12-17', '18:00')).toISOString(), status_cita: 'finalizada' },
    ],
  })
  assert.equal(result?.cita.id, 2)
})

test('detecta búsquedas con teléfono y normaliza nombres sin acentos', () => {
  assert.equal(looksLikePhoneQuery('442 123 4567'), true)
  assert.equal(looksLikePhoneQuery('+52 (443) 123-4567'), true)
  assert.equal(looksLikePhoneQuery('Diego Mendoza'), false)
  assert.equal(normalizeNameSearch('  José Ávila '), 'jose avila')
})
