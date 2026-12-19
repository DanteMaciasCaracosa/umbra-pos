import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canViewRecordDate,
  getManagerHistoryStartDate,
  MANAGER_HISTORY_DAYS_BACK,
} from './historyAccess.ts'

test('el gerente ve hoy y los siete días anteriores, pero no fechas más antiguas ni futuras', () => {
  const today = '2026-12-08'
  assert.equal(MANAGER_HISTORY_DAYS_BACK, 7)
  assert.equal(getManagerHistoryStartDate(today), '2026-12-01')
  assert.equal(canViewRecordDate('2026-12-08', false, today), true)
  assert.equal(canViewRecordDate('2026-12-01', false, today), true)
  assert.equal(canViewRecordDate('2026-11-30', false, today), false)
  assert.equal(canViewRecordDate('2026-12-09', false, today), false)
})

test('admin conserva acceso a todo el historial y el filtro rechaza fechas inválidas del gerente', () => {
  const today = '2026-12-08'
  assert.equal(canViewRecordDate('2020-01-01', true, today), true)
  assert.equal(canViewRecordDate('2027-01-01', true, today), true)
  assert.equal(canViewRecordDate('2026-02-30', false, today), false)
  assert.equal(canViewRecordDate('2026-12-01', false, 'fecha-invalida'), false)
})
