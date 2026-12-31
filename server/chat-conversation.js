// Lógica pura del chat con clientes: arma la conversación de Chatwoot para el
// POS, calcula la ventana de 24 h de WhatsApp y decide el punto rojo de
// atención. No hace llamadas de red ni a la base de datos, para poder probarla.

export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000
export const DEFAULT_BOT_PAUSE_MINUTES = 15

// Nombres con los que el bot publica en Chatwoot. El clasificador de pausa del
// bot (n8n) también los trata como bot, así que aquí se respetan igual.
const BOT_SENDER_NAMES = new Set(['umbra barberia', 'umbra barbershop', 'umbra bot'])

export const ATTENTION_REASONS = Object.freeze({
  asesor: 'Pidió hablar con un asesor',
  problema: 'Reportó un problema',
  queja: 'Envió una queja',
  apelacion: 'Apeló una inasistencia',
  aviso: 'Avisó de su cita',
})

// Patrones operativos provisionales aprobados para la etapa 4. Se evalúan solo
// cuando existe una cita activa hoy; la conversación general no los usa.
export const APPOINTMENT_NOTICE_PATTERNS = Object.freeze({
  llegada: /\b(?:llego|llegare|puedo llegar|podria llegar|voy a llegar|ya voy|me retraso|me retrasare|voy con retraso|voy tarde|llego tarde|se me hizo tarde)\b/,
  ausencia: /\b(?:no voy a poder(?: ir| asistir)?|no podre(?: ir| asistir)?|no puedo (?:ir|asistir)|no alcanzo a ir|no alcanzare a ir|no asistire|no voy a ir)\b/,
  cancelacion: /\b(?:cancelar|cancelarla|cancelo|cancelare|cancelacion)\b.{0,24}\b(?:cita|turno)\b/,
  reagenda: /\b(?:reagendar|reprogramar|cambiar|mover|posponer)\b.{0,24}\b(?:mi |la )?(?:cita|turno)\b/,
  negacionCancelacion: /\bno (?:quiero|necesito|puedo) cancelar\b/,
  negacionLlegada: /\bno (?:quiero|quisiera|me gustaria) llegar\b/,
})

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Clave de teléfono: los últimos 10 dígitos. Tolera +52, +521, espacios, etc.
export function phoneKey(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : ''
}

export function toEpochMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1_000_000_000_000 ? value * 1000 : value
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return toEpochMs(Number(value))
  const parsed = Date.parse(String(value ?? ''))
  return Number.isFinite(parsed) ? parsed : null
}

function messageKind(message) {
  const raw = message?.message_type
  if (raw === 0 || raw === '0' || raw === 'incoming') return 'incoming'
  if (raw === 1 || raw === '1' || raw === 'outgoing') return 'outgoing'
  if (raw === 2 || raw === '2' || raw === 'activity') return 'activity'
  if (raw === 3 || raw === '3' || raw === 'template') return 'template'
  return 'unknown'
}

// Una persona que contesta desde Chatwoot sale con el nombre de la barbería, igual que el bot; pero todo lo que manda el bot lleva
// su marca. Sin la marca, lo escribió alguien del equipo.
function writtenByHand(message) {
  if (messageKind(message) !== 'outgoing') return false
  const attrs = asRecord(message?.content_attributes)
  if (attrs.umbra_bot === true || attrs.umbra_staging === true) return false
  return String(asRecord(message?.sender).type || message?.sender_type || '').toLowerCase() === 'user'
}

// Quién escribió el mensaje: cliente, bot, equipo (humano) o sistema.
export function classifyAuthor(message) {
  const kind = messageKind(message)
  if (kind === 'activity') return 'sistema'
  if (kind === 'incoming') return 'cliente'
  if (kind === 'outgoing' || kind === 'template') {
    const attrs = asRecord(message?.content_attributes)
    if (attrs.umbra_bot === true || attrs.umbra_staging === true) return 'bot'
    const sender = asRecord(message?.sender)
    const senderType = String(sender.type || message?.sender_type || '').toLowerCase()
    if (/agent_?bot|bot|assistant/.test(senderType)) return 'bot'
    if (BOT_SENDER_NAMES.has(normalizeText(sender.name))) return 'bot'
    if (!senderType && !sender.name) return 'bot'
    return 'equipo'
  }
  return 'sistema'
}

const ATTACHMENT_LABELS = {
  image: '📷 Imagen',
  audio: '🎤 Audio',
  video: '🎬 Video',
  file: '📄 Archivo',
  location: '📍 Ubicación',
  contact: '👤 Contacto',
  fallback: '📎 Adjunto',
}

function itemTitle(item) {
  const record = asRecord(item)
  return String(record.title ?? record.label ?? record.value ?? '').trim()
}

// Texto legible del mensaje: los botones y listas del bot se muestran como
// opciones de texto, las respuestas a botones como el título elegido.
export function messageText(message) {
  const attrs = asRecord(message?.content_attributes)
  if (attrs.deleted === true) return 'Mensaje eliminado'
  const parts = []
  const content = String(message?.content ?? '').trim()
  if (content) parts.push(content)

  const items = Array.isArray(attrs.items) ? attrs.items : []
  const contentType = String(message?.content_type || '')
  if (contentType === 'input_select' && items.length) {
    const titles = items.map(itemTitle).filter(Boolean)
    if (titles.length) parts.push(['Opciones:', ...titles.map((title) => `• ${title}`)].join('\n'))
  } else if (contentType === 'cards' && items.length) {
    for (const card of items) {
      const record = asRecord(card)
      const lines = [record.title, record.description].map((value) => String(value ?? '').trim()).filter(Boolean)
      const actions = (Array.isArray(record.actions) ? record.actions : []).map(itemTitle).filter(Boolean)
      if (actions.length) lines.push(actions.map((title) => `• ${title}`).join('\n'))
      if (lines.length) parts.push(lines.join('\n'))
    }
  } else if (contentType === 'form' && items.length) {
    const labels = items.map(itemTitle).filter(Boolean)
    if (labels.length) parts.push(['Formulario:', ...labels.map((label) => `• ${label}`)].join('\n'))
  }

  if (!content) {
    const submitted = Array.isArray(attrs.submitted_values) ? attrs.submitted_values : []
    const chosen = submitted.map(itemTitle).filter(Boolean)
    if (chosen.length) parts.push(chosen.join(', '))
  }

  const attachments = Array.isArray(message?.attachments) ? message.attachments : []
  for (const attachment of attachments) {
    const type = String(asRecord(attachment).file_type || '').toLowerCase()
    parts.push(ATTACHMENT_LABELS[type] || ATTACHMENT_LABELS.fallback)
  }

  return parts.length ? parts.join('\n\n') : '(mensaje sin texto)'
}

// Convierte los mensajes de Chatwoot (en cualquier orden, con repetidos) en la
// lista ordenada que muestra el POS. posReplies: Map(id de mensaje -> {role}).
export function buildConversation(messages, posReplies = new Map()) {
  const byId = new Map()
  for (const message of Array.isArray(messages) ? messages : []) {
    const id = Number(message?.id)
    if (!Number.isSafeInteger(id)) continue
    byId.set(id, message)
  }
  return [...byId.values()]
    .map((message) => {
      const id = Number(message.id)
      const at = toEpochMs(message.created_at)
      const author = classifyAuthor(message)
      const sender = asRecord(message.sender)
      const posReply = posReplies.get(id) || posReplies.get(String(id))
      return {
        id,
        author,
        authorName: author === 'equipo' || author === 'cliente' ? String(sender.name || '').trim() : '',
        posRole: author === 'equipo' && posReply ? posReply.role : null,
        text: messageText(message),
        at: at === null ? null : new Date(at).toISOString(),
        private: message.private === true,
        ...(author === 'bot' && writtenByHand(message) ? { manual: true } : {}),
        failed: String(message.status || '').toLowerCase() === 'failed',
        // Confirmación de lectura de WhatsApp (Chatwoot): solo para mensajes que salen hacia el cliente.
        status: author !== 'cliente' && author !== 'sistema' && message.private !== true
          ? deliveryStatus(message.status) : null,
      }
    })
    .sort((a, b) => (Date.parse(a.at || 0) - Date.parse(b.at || 0)) || a.id - b.id)
}

// Estado de entrega normalizado: sent (✓), delivered (✓✓), read (✓✓ azul), failed. Desconocido → null.
export function deliveryStatus(value) {
  const status = String(value || '').toLowerCase()
  return ['sent', 'delivered', 'read', 'failed'].includes(status) ? status : null
}

// WhatsApp solo entrega mensajes libres si el cliente escribió en las últimas
// 24 horas. canReply es la opinión de Chatwoot (conversation.can_reply).
export function whatsappWindow(conversationItems, nowMs = Date.now(), canReply = undefined) {
  let lastIncoming = null
  for (const item of conversationItems) {
    if (item.author !== 'cliente' || item.private) continue
    const at = Date.parse(item.at || '')
    if (Number.isFinite(at) && (lastIncoming === null || at > lastIncoming)) lastIncoming = at
  }
  if (lastIncoming === null) {
    return { open: canReply === true, lastIncomingAt: null, closesAt: null }
  }
  const closesAt = lastIncoming + WHATSAPP_WINDOW_MS
  return {
    open: canReply !== false && nowMs < closesAt,
    lastIncomingAt: new Date(lastIncoming).toISOString(),
    closesAt: new Date(closesAt).toISOString(),
  }
}

const ADVISOR_REQUEST_PATTERNS = [
  /\bhablar con (un |una )?asesor(a)?\b/,
  /\bsolicitar (atencion|asesor)\b/,
  /\b(hablar|comunicarme|contactar)\b.{0,30}\b(asesor|asesora|persona|humano|humana|agente)\b/,
]

export function isAdvisorRequestText(text) {
  const folded = normalizeText(text)
  if (!folded) return false
  if (folded === 'asesor') return true
  return ADVISOR_REQUEST_PATTERNS.some((pattern) => pattern.test(folded))
}

export function isAppointmentNoticeText(text) {
  const folded = normalizeText(text)
  if (!folded || APPOINTMENT_NOTICE_PATTERNS.negacionCancelacion.test(folded)
    || APPOINTMENT_NOTICE_PATTERNS.negacionLlegada.test(folded)) return false
  return Object.entries(APPOINTMENT_NOTICE_PATTERNS)
    .some(([reason, pattern]) => !reason.startsWith('negacion') && pattern.test(folded))
}

// Mensajes del bot que confirman que se envió un caso a una persona.
const BOT_RECEIPT_PATTERNS = [
  [/recibimos tu solicitud/, 'asesor'],
  [/no pude enviar tu solicitud al asesor/, 'asesor'],
  [/recibimos tu queja/, 'queja'],
  [/recibimos tu apelacion|tu justificacion quedo registrada/, 'apelacion'],
  [/recibimos tu caso|se ha enviado tu caso a un asesor|un asesor (revisara|debe revisar)/, 'problema'],
]

export function botReceiptReason(text) {
  const folded = normalizeText(text)
  for (const [pattern, reason] of BOT_RECEIPT_PATTERNS) {
    if (pattern.test(folded)) return reason
  }
  return null
}

// El cliente ya resolvió solo lo que necesitaba: agendó, cambió o canceló.
const SOLVED_ALONE = /tu cita ha sido (agendada|modificada|cancelada)|\bcita cancelada\b|citas han sido canceladas/

const isHumanAnswer = (item) => (item.author === 'equipo' || item.manual === true) && !item.private && !item.failed

// Punto rojo: el cliente pidió un asesor o reportó un problema y nadie del
// equipo le ha respondido después. Se apaga con la primera respuesta humana
// (no privada y no fallida), venga del POS o de Chatwoot. Si solo pidió un
// asesor, también cuando después agendó, cambió o canceló por su cuenta.
export function detectAttention(conversationItems, { appointmentToday = false } = {}) {
  let pending = null
  for (const item of conversationItems) {
    if (item.private) continue
    if (item.author === 'equipo' || item.manual) {
      if (isHumanAnswer(item)) pending = null
      continue
    }
    if (pending?.reason === 'asesor' && item.author === 'bot' && SOLVED_ALONE.test(normalizeText(item.text))) {
      pending = null
      continue
    }
    let reason = null
    if (item.author === 'cliente' && isAdvisorRequestText(item.text)) reason = 'asesor'
    else if (item.author === 'bot') reason = botReceiptReason(item.text)
    if (!reason) continue
    // Se conserva la hora de la primera señal; el motivo más específico
    // (problema, queja, apelación) gana sobre el genérico "asesor".
    pending = pending
      ? { ...pending, reason: reason !== 'asesor' ? reason : pending.reason }
      : { reason, since: item.at }
  }
  if (appointmentToday) {
    let lastIncomingIndex = -1
    for (let index = 0; index < conversationItems.length; index++) {
      const item = conversationItems[index]
      if (item.author === 'cliente' && !item.private) lastIncomingIndex = index
    }
    const lastIncoming = conversationItems[lastIncomingIndex]
    const humanAnsweredAfter = lastIncomingIndex >= 0 && conversationItems
      .slice(lastIncomingIndex + 1)
      .some(isHumanAnswer)
    if (lastIncoming && !humanAnsweredAfter && isAppointmentNoticeText(lastIncoming.text)) {
      return {
        needsAttention: true,
        reason: 'aviso',
        label: ATTENTION_REASONS.aviso,
        since: lastIncoming.at,
      }
    }
  }
  if (!pending) return { needsAttention: false, reason: null, label: null, since: null }
  return { needsAttention: true, reason: pending.reason, label: ATTENTION_REASONS[pending.reason], since: pending.since }
}

// Pausa aproximada del bot: n8n pausa al bot unos minutos después del último
// mensaje humano. Es solo informativo; la pausa real la controla n8n.
export function botPause(conversationItems, nowMs = Date.now(), minutes = DEFAULT_BOT_PAUSE_MINUTES) {
  let lastHuman = null
  for (const item of conversationItems) {
    if (item.author !== 'equipo' || item.private || item.failed) continue
    const at = Date.parse(item.at || '')
    if (Number.isFinite(at) && (lastHuman === null || at > lastHuman)) lastHuman = at
  }
  if (lastHuman === null) return { active: false, until: null }
  const until = lastHuman + minutes * 60 * 1000
  return { active: nowMs < until, until: new Date(until).toISOString() }
}

export function previewText(text, max = 120) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
