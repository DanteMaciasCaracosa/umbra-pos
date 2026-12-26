import test from 'node:test'
import assert from 'node:assert/strict'
import { loadUnansweredCallIds } from './unanswered-calls.js'

test('devuelve los IDs de citas sin respuesta como texto', async () => {
  const db = { query: async (_sql, params) => { assert.deepEqual(params, [[4, 5]]); return { rows: [{ id: '5' }] } } }
  assert.deepEqual([...await loadUnansweredCallIds(db, [4, 5])], ['5'])
})

test('si la tabla no existe la agenda sigue funcionando', async () => {
  const original = console.error
  console.error = () => {}
  try {
    const db = { query: async () => { throw new Error('relation does not exist') } }
    assert.equal((await loadUnansweredCallIds(db, [1])).size, 0)
  } finally { console.error = original }
})

test('sin citas no consulta la base', async () => {
  assert.equal((await loadUnansweredCallIds({ query: () => { throw new Error('no') } }, [])).size, 0)
})
