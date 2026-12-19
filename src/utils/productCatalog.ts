import type { Product, Ticket } from '../types'

export type FixedProductId = 'polvo'

export interface FixedProductConfig {
  id: FixedProductId
  name: string
  unitPrice: number
  unitCost: number
}

export const FIXED_PRODUCT_CATALOG: Record<FixedProductId, FixedProductConfig> = {
  polvo: {id: 'polvo', name: 'Polvo ($200 c/u)', unitPrice: 200, unitCost: 116.6},
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

export const getFixedProductConfig = (id: string): FixedProductConfig | undefined => (
  Object.prototype.hasOwnProperty.call(FIXED_PRODUCT_CATALOG, id)
    ? FIXED_PRODUCT_CATALOG[id as FixedProductId]
    : undefined
)

export const createFixedProductLine = (id: FixedProductId, quantity = 0): Product => {
  const config = FIXED_PRODUCT_CATALOG[id]
  const normalizedQuantity = Math.max(0, Math.floor(Number.isFinite(quantity) ? quantity : 0))
  return {
    id: config.id,
    name: config.name,
    amount: roundMoney(config.unitPrice * normalizedQuantity),
    cost: config.unitCost,
    quantity: normalizedQuantity,
  }
}

export const createFixedProductLines = (): Product[] => (
  (Object.keys(FIXED_PRODUCT_CATALOG) as FixedProductId[]).map((id) => createFixedProductLine(id))
)

export const getProductQuantity = (product: Product): number => {
  if (product.quantity !== undefined && Number.isFinite(Number(product.quantity))) {
    return Math.max(0, Math.floor(Number(product.quantity)))
  }
  const config = getFixedProductConfig(product.id)
  return config
    ? Math.max(0, Math.round(Number(product.amount || 0) / config.unitPrice))
    : Number(product.amount || 0) > 0 ? 1 : 0
}

export const calculateProductCost = (product: Product): number | null => {
  if (product.cost === undefined || !Number.isFinite(Number(product.cost))) return null
  return roundMoney(Math.max(0, Number(product.cost)) * getProductQuantity(product))
}

export const calculateProductGrossMargin = (product: Product): number | null => {
  const cost = calculateProductCost(product)
  if (cost === null) return null
  return roundMoney(Number(product.amount || 0) - cost)
}

export const isProductOnlyTicket = (ticket: Pick<Ticket, 'items' | 'products' | 'tip'>): boolean => (
  (ticket.items || []).length === 0 && (ticket.products || []).length > 0 && Number(ticket.tip || 0) === 0
)

export const isPowderSaleTicket = (ticket: Pick<Ticket, 'items' | 'products' | 'tip'>): boolean => (
  (ticket.products || []).some((product) => product.id === 'polvo')
)

export const getPowderSaleTickets = <T extends Pick<Ticket, 'items' | 'products' | 'tip'>>(tickets: T[]): T[] => (
  tickets.filter(isPowderSaleTicket)
)
