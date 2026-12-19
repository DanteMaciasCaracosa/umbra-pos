import test from 'node:test'
import assert from 'node:assert/strict'
import {getMexicoDateKey, parseMoneyInput} from './formatting.ts'

test('parseMoneyInput supports decimal commas and grouped thousands without multiplying amounts', () => {
  assert.equal(parseMoneyInput('1,50'),1.5)
  assert.equal(parseMoneyInput('1,234.56'),1234.56)
  assert.equal(parseMoneyInput('1.234,56'),1234.56)
  assert.equal(parseMoneyInput('1,234'),1234)
  assert.equal(parseMoneyInput('0.10'),0.1)
  assert.equal(parseMoneyInput(''),null)
  assert.equal(parseMoneyInput('-10'),null)
})

test('getMexicoDateKey usa la fecha de la cita en la zona horaria de México', () => {
  assert.equal(getMexicoDateKey('2026-10-21T05:30:00.000Z'), '2026-10-20')
  assert.equal(getMexicoDateKey('2026-10-21T18:00:00.000Z'), '2026-10-21')
  assert.equal(getMexicoDateKey('not-a-date'), '')
})
