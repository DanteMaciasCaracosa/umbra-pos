import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreMissingRegisteredVisits } from './pos-state.ts'
import type { DailyRecord, Ticket } from '../types/index.ts'

const ticket = (id: string, registeredBy?: 'admin' | 'gerente'): Ticket => ({
  id,
  date: '2026-11-17',
  timestamp: '',
  items: [{serviceId: 'corte', quantity: 1}],
  products: [],
  tip: 0,
  total: 150,
  subtotal: 150,
  ...(registeredBy ? {registeredBy} : {}),
})

test('restaura visitas auditadas faltantes y conserva los cambios locales de ese día', () => {
  const pending: Record<string, DailyRecord> = {
    '2026-11-17': {
      date: '2026-11-17',
      tickets: [ticket('local-ticket')],
      expenses: [{id: 'expense-local', date: '2026-11-17', timestamp: '', description: 'Insumos', amount: 20}],
      isClosed: false,
    },
  }
  const server: Record<string, DailyRecord> = {
    '2026-11-17': {
      date: '2026-11-17',
      tickets: [ticket('local-ticket'), ticket('audited-ticket', 'admin')],
      expenses: [{id: 'expense-server', date: '2026-11-17', timestamp: '', description: 'Renta', amount: 50}],
      isClosed: true,
    },
  }

  const result = restoreMissingRegisteredVisits(pending, server)
  assert.equal(result.restoredVisits, 1)
  assert.deepEqual(result.records['2026-11-17'].tickets.map((item) => item.id), ['local-ticket', 'audited-ticket'])
  assert.equal(result.records['2026-11-17'].expenses[0].id, 'expense-local',
    'gastos locales pendientes se conservan')
  assert.equal(result.records['2026-11-17'].isClosed, false,
    'los datos locales existentes del día se conservan')
  assert.equal(pending['2026-11-17'].tickets.length, 1, 'la entrada original no se muta')
})

test('recupera el día completo si falta localmente y no duplica visitas presentes', () => {
  const pending: Record<string, DailyRecord> = {
    '2026-11-17': {
      date: '2026-11-17', tickets: [ticket('already-present', 'gerente')], expenses: [], isClosed: false,
    },
  }
  const server: Record<string, DailyRecord> = {
    '2026-11-16': {
      date: '2026-11-16', tickets: [ticket('older-audit', 'admin')],
      expenses: [{id: 'expense-old', date: '2026-11-16', timestamp: '', description: 'Renta', amount: 80}],
      closingCash: 500, discrepancy: 20, isClosed: true,
    },
    '2026-11-17': {
      date: '2026-11-17', tickets: [ticket('already-present', 'gerente')], expenses: [], isClosed: false,
    },
  }

  const result = restoreMissingRegisteredVisits(pending, server)
  assert.equal(result.restoredVisits, 1)
  assert.deepEqual(result.records['2026-11-16'], server['2026-11-16'])
  assert.equal(result.records['2026-11-17'].tickets.length, 1)
})
