import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateProductCost,
  calculateProductGrossMargin,
  createFixedProductLine,
  getPowderSaleTickets,
  isProductOnlyTicket,
  isPowderSaleTicket,
} from './productCatalog.ts'

test('Polvo se vende a $200, cuesta $116.60 y deja $83.40 de margen bruto por unidad', () => {
  const single = createFixedProductLine('polvo', 1)
  assert.equal(single.amount, 200)
  assert.equal(single.cost, 116.6)
  assert.equal(calculateProductCost(single), 116.6)
  assert.equal(calculateProductGrossMargin(single), 83.4)

  const three = createFixedProductLine('polvo', 3)
  assert.equal(three.amount, 600)
  assert.equal(calculateProductCost(three), 349.8)
  assert.equal(calculateProductGrossMargin(three), 250.2)
})

test('la cantidad fija de Polvo no permite fracciones ni cantidades negativas', () => {
  assert.equal(createFixedProductLine('polvo', 1.8).quantity, 1)
  assert.equal(createFixedProductLine('polvo', -2).quantity, 0)
})

test('las ventas de Polvo se separan de tickets de servicios', () => {
  const productSale = {items: [], products: [createFixedProductLine('polvo', 1)], tip: 0}
  const mixedLegacyTicket = {items: [{serviceId: 'corte', quantity: 1}], products: [createFixedProductLine('polvo', 1)], tip: 0}
  const serviceTicket = {items: [{serviceId: 'corte', quantity: 1}], products: [], tip: 0}
  const oldProductSale = {items: [], products: [{id: 'legacy', name: 'old', amount: 100}], tip: 0}
  assert.equal(isProductOnlyTicket(productSale), true)
  assert.equal(isPowderSaleTicket(productSale), true)
  assert.equal(isProductOnlyTicket(serviceTicket), false)
  assert.equal(isPowderSaleTicket(serviceTicket), false)
  assert.equal(isProductOnlyTicket(mixedLegacyTicket), false)
  assert.equal(isPowderSaleTicket(mixedLegacyTicket), true)
  assert.equal(isProductOnlyTicket(oldProductSale), true)
  assert.equal(isPowderSaleTicket(oldProductSale), false)
  assert.deepEqual(
    getPowderSaleTickets([productSale, mixedLegacyTicket, serviceTicket, oldProductSale]),
    [productSale, mixedLegacyTicket],
  )
})
