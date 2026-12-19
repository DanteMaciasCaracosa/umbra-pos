// Devuelve la fecha LOCAL como "YYYY-MM-DD" (no UTC, evita el bug de +1 día)
export const getLocalDateKey = (date: Date = new Date()): string => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export const getMexicoDateKey = (value: Date | string | number): string => {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export const createRecordId = (): string => {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  } catch {
    // Use the collision-resistant fallback below in environments without Web Crypto.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

export const formatCurrency = (amount: number): string => {
  return `${amount.toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} MXN`
}

export const formatNumberInput = (value: string): string => {
  if (!value) return ''

  // Solo permitir números y un punto decimal
  const cleaned = value.replace(/[^\d.]/g, '')

  // Si está vacío después de limpiar, retorna vacío
  if (!cleaned) return ''

  // Asegurar solo un punto decimal
  const parts = cleaned.split('.')
  const integerPart = parts[0]
  const decimalPart = parts[1] ? parts[1].slice(0, 2) : ''

  // Convertir a número para validar no negativos
  const num = parseFloat(integerPart) || 0
  if (num < 0) return ''

  // Formatear con comas
  const formatted = num.toLocaleString('es-MX', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })

  // Agregar decimales si existen
  if (decimalPart) {
    return formatted + '.' + decimalPart
  }

  return formatted
}

// Acepta el separador decimal del teclado (punto o coma) y evita interpretar
// "1,50" como mil quinientos pesos. El estado siempre conserva un número seguro.
export const parseMoneyInput = (raw: string): number | null => {
  let value = String(raw || '').trim().replace(/[^\d.,-]/g, '')
  if (!value || value.startsWith('-')) return null
  const comma = value.lastIndexOf(',')
  const dot = value.lastIndexOf('.')
  if (comma >= 0 && dot >= 0) {
    value = comma > dot
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '')
  } else if (comma >= 0) {
    const parts = value.split(',')
    const isThousands = parts.length > 1 && parts[0].length >= 1
      && parts.slice(1).every((part) => part.length === 3)
    value = isThousands ? parts.join('') : value.replace(',', '.')
  } else if (dot >= 0 && value.split('.').length > 2) {
    const parts = value.split('.')
    const decimal = parts.pop() || ''
    value = parts.join('') + '.' + decimal
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return Math.round((parsed + Number.EPSILON) * 100) / 100
}

export const formatTime = (isoString: string): string => {
  try {
    const date = new Date(isoString)
    const hour = date.getHours()
    const minute = date.getMinutes()
    const period = hour >= 12 ? 'p.m.' : 'a.m.'
    const displayHour = hour % 12 || 12

    return `${displayHour}:${minute.toString().padStart(2, '0')} ${period}`
  } catch {
    return ''
  }
}

export const formatDateFull = (isoString: string): string => {
  try {
    const date = new Date(isoString)
    const dateStr = date.toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })

    return dateStr
      .split(' ')
      .map((word, i) => (i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
      .join(' ')
  } catch {
    return ''
  }
}

export const formatDateTime = (isoString: string): string => {
  const date = formatDateFull(isoString)
  const time = formatTime(isoString)
  return `${date} • ${time}`
}
