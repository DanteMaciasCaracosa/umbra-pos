export const getExpenseDisplayName = <T extends {description: string}>(expense: T): string => {
  const description = String(expense.description || '')
  const hasPurchaseLink = Object.keys(expense).some((key) => key.toLowerCase().endsWith('purchaseid'))
  if (hasPurchaseLink || /^Compra de \d+\s+\S+\s+a\s+[\d,.]+\s+MXN$/i.test(description)) {
    return 'Compra de inventario'
  }
  return description
}
