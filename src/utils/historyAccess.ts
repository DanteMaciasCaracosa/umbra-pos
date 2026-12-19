export const MANAGER_HISTORY_DAYS_BACK = 7

const isValidDateKey = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export const getManagerHistoryStartDate = (today: string): string => {
  if (!isValidDateKey(today)) return ''
  const start = new Date(`${today}T00:00:00.000Z`)
  start.setUTCDate(start.getUTCDate() - MANAGER_HISTORY_DAYS_BACK)
  return start.toISOString().slice(0, 10)
}

// El gerente ve hoy y hasta siete días completos anteriores; admin conserva
// acceso a todo el historial, tal como antes.
export const canViewRecordDate = (date: string, isAdmin: boolean, today: string): boolean => {
  if (isAdmin) return true
  if (!isValidDateKey(date) || !isValidDateKey(today)) return false
  const startDate = getManagerHistoryStartDate(today)
  return date >= startDate && date <= today
}
