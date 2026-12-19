import assert from 'node:assert/strict'
import test from 'node:test'
import {getExpenseDisplayName} from './expenseDisplay.ts'

test('oculta el nombre de productos retirados al mostrar un gasto histórico vinculado', () => {
  assert.equal(getExpenseDisplayName({description:'Compra de 3 unidades a 50.00 MXN'}), 'Compra de inventario')
  assert.equal(getExpenseDisplayName({description:'Compra anterior',purchaseId:'old'}), 'Compra de inventario')
  assert.equal(getExpenseDisplayName({description:'Compra antigua'}), 'Compra antigua')
  assert.equal(getExpenseDisplayName({description:'Luz'}), 'Luz')
})
