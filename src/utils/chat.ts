// Utilidades puras del chat con clientes (sin React ni red), para poder probarlas.
import type { ChatAttentionSummary, ChatMessage } from '../types'

const MEXICO_TZ = 'America/Mexico_City'

// Últimos 10 dígitos: así coinciden +52, +521 y formatos con espacios.
export const chatPhoneKey = (raw: string | null | undefined): string => {
  const digits = String(raw ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : ''
}

export const attentionForPhone = (
  summary: ChatAttentionSummary | null,
  telefono: string | null | undefined
): ChatAttentionSummary['items'][number] | null => {
  const key = chatPhoneKey(telefono)
  if (!summary || !key) return null
  return summary.items.find((item) => item.telefonoKey === key) || null
}

// Une mensajes nuevos con los ya cargados, sin repetidos y en orden.
export const mergeChatMessages = (current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] => {
  const byId = new Map<number, ChatMessage>()
  for (const message of current) byId.set(message.id, message)
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) =>
    (Date.parse(a.at || '') || 0) - (Date.parse(b.at || '') || 0) || a.id - b.id)
}

const dayKey = (value: string | number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: MEXICO_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(value))

export const formatChatTime = (iso: string | null): string => {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  return new Intl.DateTimeFormat('es-MX', { timeZone: MEXICO_TZ, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(new Date(iso))
    .replace(/\s?a\.?\s?m\.?/i, ' a.m.')
    .replace(/\s?p\.?\s?m\.?/i, ' p.m.')
}

export const chatDayLabel = (iso: string | null, nowMs = Date.now()): string => {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  const key = dayKey(iso)
  if (key === dayKey(nowMs)) return 'Hoy'
  if (key === dayKey(nowMs - 24 * 60 * 60 * 1000)) return 'Ayer'
  const label = new Intl.DateTimeFormat('es-MX', {
    timeZone: MEXICO_TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(iso))
  return label.charAt(0).toUpperCase() + label.slice(1)
}

// Agrupa los mensajes por día (hora de México) para los separadores del chat.
export const groupChatByDay = (messages: ChatMessage[]): Array<{ key: string; messages: ChatMessage[] }> => {
  const groups: Array<{ key: string; messages: ChatMessage[] }> = []
  for (const message of messages) {
    const key = message.at && Number.isFinite(Date.parse(message.at)) ? dayKey(message.at) : 'sin-fecha'
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.messages.push(message)
    else groups.push({ key, messages: [message] })
  }
  return groups
}

export const relativeChatTime = (iso: string | null, nowMs = Date.now()): string => {
  const at = Date.parse(iso || '')
  if (!Number.isFinite(at)) return ''
  const minutes = Math.floor((nowMs - at) / 60000)
  if (minutes < 1) return 'ahora'
  if (minutes < 60) return `${minutes} min`
  if (dayKey(at) === dayKey(nowMs)) return formatChatTime(iso)
  if (dayKey(at) === dayKey(nowMs - 24 * 60 * 60 * 1000)) return 'Ayer'
  return new Intl.DateTimeFormat('es-MX', { timeZone: MEXICO_TZ, day: 'numeric', month: 'short' }).format(new Date(at))
}

export interface FormattedSegment {
  text: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
}

// Formato básico de WhatsApp: *negrita*, _cursiva_ y ~tachado~ (sin HTML).
export const parseWhatsappFormatting = (text: string): FormattedSegment[] => {
  const segments: FormattedSegment[] = []
  const pattern = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) segments.push({ text: text.slice(last, index) })
    const token = match[0]
    const inner = token.slice(1, -1)
    if (token.startsWith('*')) segments.push({ text: inner, bold: true })
    else if (token.startsWith('_')) segments.push({ text: inner, italic: true })
    else segments.push({ text: inner, strike: true })
    last = index + token.length
  }
  if (last < text.length) segments.push({ text: text.slice(last) })
  return segments
}

export const chatAuthorLabel = (message: Pick<ChatMessage, 'author' | 'authorName' | 'posRole'>): string => {
  if (message.author === 'cliente') return 'Cliente'
  if (message.author === 'bot') return 'Bot'
  if (message.author === 'sistema') return 'Sistema'
  if (message.posRole === 'admin') return 'POS · Administrador'
  if (message.posRole === 'gerente') return 'POS · Gerente'
  return message.authorName ? `Equipo · ${message.authorName}` : 'Equipo'
}

// Aviso de ventana cerrada de WhatsApp.
export const closedWindowNotice = (lastIncomingAt: string | null, nowMs = Date.now()): string => {
  const base = 'WhatsApp solo entrega mensajes libres si el cliente escribió en las últimas 24 horas.'
  if (!lastIncomingAt) return `${base} Este cliente no ha escrito recientemente, así que no se puede responder desde aquí.`
  return `${base} Último mensaje del cliente: ${chatDayLabel(lastIncomingAt, nowMs)}, ${formatChatTime(lastIncomingAt)}. Podrás responder cuando vuelva a escribir.`
    .replace('m.. ', 'm. ')
}

// Hasta cuándo se puede responder: "hasta 7:04 p.m." o "hasta mañana 7:04 p.m.".
export const windowUntilLabel = (closesAt: string | null, nowMs = Date.now()): string => {
  if (!closesAt || !Number.isFinite(Date.parse(closesAt))) return ''
  const time = formatChatTime(closesAt)
  if (dayKey(closesAt) === dayKey(nowMs)) return `hasta ${time}`
  if (dayKey(closesAt) === dayKey(nowMs + 24 * 60 * 60 * 1000)) return `hasta mañana ${time}`
  return `hasta ${chatDayLabel(closesAt, nowMs)} ${time}`
}
