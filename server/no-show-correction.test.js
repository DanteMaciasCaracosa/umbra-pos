import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateNoShowCorrectionCounts,
  manualNoShowBanNotificationPayload,
  manualNoShowBanTransition,
  shouldAutoBanForNoShows,
  shouldReverseAutomaticBan,
  validateManualNoShowCount,
  validateManualNoShowReason,
} from './no-show-correction.js'

test('un solo no-show no bloquea; el segundo bloquea y un cliente ya bloqueado no dispara otro ban', () => {
  assert.equal(shouldAutoBanForNoShows({inasistencias: 1, estado: 'activo'}), false)
  assert.equal(shouldAutoBanForNoShows({inasistencias: 2, estado: 'activo'}), true)
  assert.equal(shouldAutoBanForNoShows({inasistencias: 3, estado: 'baneado'}), false)
})

test('corregir una inasistencia resta solo el contador de inasistencias y suma una visita finalizada', () => {
  assert.deepEqual(calculateNoShowCorrectionCounts({
    inasistencias: 2, totalCitas: 8,
  }), {inasistencias: 1, totalCitas: 9})
})

test('la corrección solo resta inasistencias y suma una visita', () => {
  assert.deepEqual(calculateNoShowCorrectionCounts({
    inasistencias: 1, totalCitas: 5,
  }), {inasistencias: 0, totalCitas: 6})
})

test('los contadores de inasistencia no bajan de cero', () => {
  assert.deepEqual(calculateNoShowCorrectionCounts({
    inasistencias: 0, totalCitas: null,
  }), {inasistencias: 0, totalCitas: 1})
})

test('solo revierte un baneo automático si corregir la cita deja menos de dos inasistencias', () => {
  assert.equal(shouldReverseAutomaticBan({
    wasBanned: true, inasistencias: 1, lastAction: 'ban', lastAdminUser: 'auto:inasistencia',
  }), true)
  assert.equal(shouldReverseAutomaticBan({
    wasBanned: true, inasistencias: 2, lastAction: 'ban', lastAdminUser: 'auto:inasistencia',
  }), false)
  assert.equal(shouldReverseAutomaticBan({
    wasBanned: true, inasistencias: 1, lastAction: 'ban', lastAdminUser: 'admin',
  }), false)
})

test('el ajuste manual valida enteros de 0 a 2 y rechaza fracciones o valores fuera de rango', () => {
  assert.deepEqual(validateManualNoShowCount('0'), {ok:true,value:0})
  assert.deepEqual(validateManualNoShowCount('1'), {ok:true,value:1})
  assert.deepEqual(validateManualNoShowCount('2'), {ok:true,value:2})
  for (const value of ['', null, '1.5', '-1', '3', '20', 'abc']) {
    assert.equal(validateManualNoShowCount(value).ok, false, String(value))
  }
})

test('el motivo del ajuste manual se valida y se guarda sin espacios externos', () => {
  assert.deepEqual(validateManualNoShowReason('  corrección autorizada  '),
    {ok:true,text:'corrección autorizada'})
  assert.equal(validateManualNoShowReason('abc').ok, false)
  assert.equal(validateManualNoShowReason('     ').ok, false)
  assert.equal(validateManualNoShowReason(null).ok, false)
})

test('ajustar el contador aplica el umbral y solo revierte bloqueos automáticos', () => {
  assert.deepEqual(manualNoShowBanTransition({estado:'activo',inasistencias:2}),
    {shouldBan:true,shouldUnban:false})
  assert.deepEqual(manualNoShowBanTransition({estado:'baneado',inasistencias:1,
    lastAction:'ban',lastAdminUser:'auto:inasistencia'}),{shouldBan:false,shouldUnban:true})
  assert.deepEqual(manualNoShowBanTransition({estado:'baneado',inasistencias:1,
    lastAction:'ban',lastAdminUser:'admin'}),{shouldBan:false,shouldUnban:false})
})

test('al aplicar un baneo por ajuste manual se envía la misma notificación que el botón Banear', () => {
  const transition = manualNoShowBanTransition({estado:'activo',inasistencias:2})
  assert.deepEqual(manualNoShowBanNotificationPayload({
    ...transition, telefono:'5215550000000', motivo:'Dos inasistencias confirmadas.',
  }), {
    tipo:'ban_manual',
    telefono:'5215550000000',
    motivo:'Dos inasistencias confirmadas.',
  })
  assert.equal(manualNoShowBanNotificationPayload({
    shouldBan:false, telefono:'5215550000000', motivo:'No debe avisar',
  }), null)
})
