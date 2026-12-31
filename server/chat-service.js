// Servicio del chat con clientes dentro del POS. Junta Chatwoot (historial y
// envío), la base de clientes (nombres) y la base POS (auditoría de quién
// respondió). Recibe sus dependencias por parámetro para poder probarlo.
import {
  botPause,
  buildConversation,
  classifyAuthor,
  DEFAULT_BOT_PAUSE_MINUTES,
  detectAttention,
  normalizeText,
  phoneKey,
  previewText,
  toEpochMs,
  whatsappWindow,
} from './chat-conversation.js'
import { ChatwootError } from './chatwoot-client.js'
import { attachmentMetadata, validateChatUpload } from './chat-media.js'
import {
  DEFAULT_GERENTE_CHAT_MINUTOS,
  chatWindowForCita,
  findChatEligibleCita,
  looksLikePhoneQuery,
  mexicoDateKey,
  normalizeNameSearch,
} from './gerente-policy.js'

export class ChatError extends Error {
  constructor(message, status = 400, code = undefined, details = undefined) {
    super(message)
    this.name = 'ChatError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const CHAT_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_chat_replies (
    id BIGSERIAL PRIMARY KEY,
    conversation_id BIGINT NOT NULL,
    chatwoot_message_id BIGINT,
    cliente_telefono TEXT NOT NULL,
    sent_by_role TEXT NOT NULL CHECK (sent_by_role IN ('admin','gerente')),
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'enviando' CHECK (status IN ('enviando','enviado','error')),
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS pos_chat_replies_message_idx ON pos_chat_replies (chatwoot_message_id);
  CREATE INDEX IF NOT EXISTS pos_chat_replies_conversation_idx ON pos_chat_replies (conversation_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS pos_chat_atendidas (
    conversation_id BIGINT PRIMARY KEY,
    atendida_por TEXT NOT NULL CHECK (atendida_por IN ('admin','gerente')),
    atendida_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    deshecha_en TIMESTAMPTZ,
    deshecha_por TEXT CHECK (deshecha_por IS NULL OR deshecha_por IN ('admin','gerente'))
  );
  CREATE TABLE IF NOT EXISTS pos_chat_lecturas (
    rol TEXT NOT NULL CHECK (rol IN ('admin','gerente')),
    conversation_id BIGINT NOT NULL,
    leido_hasta_msg_id BIGINT,
    leido_en TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (rol, conversation_id)
  );
`

export const MESSAGE_PAGE_SIZE = 20
export const INBOX_PAGE_SIZE = 25
export const ATTENTION_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000
const MAX_ATTENTION_PAGES = 5
const MAX_WINDOW_LOOKBACK_PAGES = 3
const MAX_SUMMARY_PAGES = 10 // alcanza para los siete días en que un aviso sigue vigente
const VISIT_MS = 60 * 60 * 1000
const MAX_MESSAGE_LENGTH = 4000
const NO_ATTENTION = Object.freeze({ needsAttention: false, reason: null, label: null, since: null })

// ---- Bandeja rápida ----
// Chatwoot tarda ≈0.5 s en listar y ≈0.15 s por conversación. Antes cada consulta pedía los mensajes de las 25 conversaciones: 65
// llamadas al abrir, 26 más cada 8 s y, junto con el contador rojo, más de 200 (12 s). Ahora:
//  · se guarda un resumen por conversación y solo se relee la que tuvo actividad;
//  · la lista se contesta con lo último conocido y se actualiza por detrás;
//  · dos consultas a la vez comparten la misma lectura.
const LIST_FRESH_MS = 4 * 1000 // hasta aquí la lista se considera al día
const LIST_STALE_MS = 5 * 60 * 1000 // hasta aquí se puede mostrar mientras se actualiza
const OLDER_PAGES_MS = 30 * 1000
const FULL_PASS_MS = 2 * 60 * 1000 // cada cuánto se repasan las páginas 2 en adelante para el contador
const DIGEST_SETTLE_MS = 60 * 1000 // un mensaje recién enviado todavía puede cambiar a «falló»
const DIGEST_RECHECK_MS = 5 * 1000
const MAX_DIGESTS = 1000
const EMPTY_DIGEST = Object.freeze({
  lastIncomingId: 0,
  lastIncomingAt: null,
  lastHumanAt: null,
  last: null,
  attention: Object.freeze({ general: NO_ATTENTION, cita: NO_ATTENTION }),
})

// CHAT_SEND_ALLOWLIST="+5214431313805,..." limita los envíos (desarrollo).
export function parseAllowlist(raw) {
  return new Set(String(raw || '').split(',').map(phoneKey).filter(Boolean))
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

function minMessageId(messages) {
  const ids = messages.map((message) => Number(message?.id)).filter(Number.isSafeInteger)
  return ids.length ? Math.min(...ids) : null
}

function cleanName(value) {
  const name = String(value ?? '').trim()
  return name && normalizeText(name) !== 'unknown' ? name : ''
}

export function createChatService({
  chatwoot,
  clientesPool,
  pool,
  inboxId = null,
  allowlist = new Set(),
  now = () => Date.now(),
  botPauseMinutes = DEFAULT_BOT_PAUSE_MINUTES,
  gerenteChatMinutes = DEFAULT_GERENTE_CHAT_MINUTOS,
  maxUploadBytes,
  convertAudio,
  writeAudit,
  logger = console,
  conversationCacheMs = 5 * 60 * 1000,
  summaryCacheMs = 15 * 1000,
} = {}) {
  const conversationCache = new Map()
  const readCursorCache = new Map()
  const pages = new Map() // página → { value, at, inflight }
  const digests = new Map() // conversación → { activity, at, value, inflight }
  let recents = new Map() // conversación → su versión más nueva
  let fullPassAt = -Infinity
  let summaryCache = null
  let summaryInflight = null
  let summaryVersion = 0

  const isWhatsappConversation = (conversation) => {
    if (!conversation) return false
    if (inboxId) return Number(conversation.inbox_id) === Number(inboxId)
    return /whatsapp/i.test(String(conversation.meta?.channel || conversation.channel || ''))
  }
  const conversationPhone = (conversation) =>
    String(conversation?.meta?.sender?.phone_number || conversation?.contact_inbox?.source_id || '')
  const lastActivityMs = (conversation) => toEpochMs(conversation?.last_activity_at ?? conversation?.timestamp) ?? 0

  function remember(conversations) {
    for (const conversation of conversations) {
      if (!isWhatsappConversation(conversation)) continue
      const id = Number(conversation.id)
      const known = recents.get(id)
      if (!known || lastActivityMs(conversation) >= lastActivityMs(known)) recents.set(id, conversation)
    }
  }

  function fetchPage(page) {
    if (!pages.has(page)) pages.set(page, { value: null, at: -Infinity, inflight: null })
    const entry = pages.get(page)
    if (!entry.inflight) {
      entry.inflight = chatwoot.listConversations({ inboxId, page })
        .then((value) => {
          entry.value = value
          entry.at = now()
          remember(value)
          return value
        })
        .finally(() => { entry.inflight = null })
    }
    return entry.inflight
  }

  async function conversationPage(page, { maxAgeMs = LIST_FRESH_MS, staleOk = false } = {}) {
    const entry = pages.get(page)
    const age = entry?.value ? now() - entry.at : Infinity
    if (age <= maxAgeMs) return { raw: entry.value, stale: false }
    if (staleOk && age <= LIST_STALE_MS) {
      fetchPage(page).catch(() => undefined)
      return { raw: entry.value, stale: true }
    }
    return { raw: await fetchPage(page), stale: false }
  }

  // Conversaciones con actividad reciente. La página 1 siempre va al día y cualquier mensaje nuevo sube su conversación a ella, así
  // que las demás páginas basta repasarlas cada par de minutos.
  async function recentConversations() {
    const cutoff = now() - ATTENTION_LOOKBACK_MS
    let { raw } = await conversationPage(1)
    if (now() - fullPassAt >= FULL_PASS_MS) {
      const all = [...raw]
      for (let page = 2; page <= MAX_SUMMARY_PAGES; page++) {
        if (raw.length < INBOX_PAGE_SIZE || Math.min(...raw.map(lastActivityMs)) < cutoff) break
        raw = (await conversationPage(page)).raw
        all.push(...raw)
      }
      recents = new Map()
      remember(all)
      fullPassAt = now()
      for (const [page, entry] of pages) {
        if (page > MAX_SUMMARY_PAGES && now() - entry.at > LIST_STALE_MS) pages.delete(page)
      }
    }
    return [...recents.values()]
      .filter((conversation) => lastActivityMs(conversation) >= cutoff)
      .sort((a, b) => lastActivityMs(b) - lastActivityMs(a))
      .slice(0, MAX_SUMMARY_PAGES * INBOX_PAGE_SIZE)
  }

  async function eligibleManagerAppointments() {
    const instant = now()
    const today = mexicoDateKey(instant)
    const result = await clientesPool.query(
      `SELECT c.id::text AS id, c.cliente_telefono, c.inicio, c.status_cita,
              u.nombre AS cliente_nombre
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono=c.cliente_telefono
       WHERE (c.inicio AT TIME ZONE 'America/Mexico_City')::date=$1::date
         AND c.status_cita IN ('pendiente','finalizada')
       ORDER BY c.inicio`,
      [today],
    )
    return result.rows.flatMap((cita) => {
      const eligible = findChatEligibleCita({
        citas: [cita],
        now: instant,
        minutes: gerenteChatMinutes,
      })
      return eligible ? [{ ...cita, ventanaHasta: eligible.ventana.hasta }] : []
    })
  }

  // Quien pidió un asesor o avisó de su cita y después vino, ya fue atendido en persona. Teléfono → hora de su última visita.
  async function recentVisits(keys) {
    const unique = [...new Set(keys.filter(Boolean))]
    if (!unique.length) return new Map()
    try {
      const result = await clientesPool.query(
        `SELECT cliente_telefono, max(inicio) AS inicio
         FROM citas
         WHERE status_cita='finalizada' AND inicio >= $1 AND inicio <= $2
           AND right(regexp_replace(cliente_telefono, '\\D', '', 'g'), 10)=ANY($3::text[])
         GROUP BY cliente_telefono`,
        [new Date(now() - ATTENTION_LOOKBACK_MS), new Date(now()), unique],
      )
      return new Map(result.rows.map((row) => [phoneKey(row.cliente_telefono), new Date(row.inicio).getTime()]))
    } catch (error) {
      logger.error('No se pudo revisar si el cliente ya vino:', error?.code || 'error')
      return new Map()
    }
  }
  const afterVisit = (attention, visitMs) => (
    attention.needsAttention && ['asesor', 'aviso'].includes(attention.reason)
      && Number.isFinite(visitMs) && visitMs + VISIT_MS > Date.parse(attention.since || 0) ? NO_ATTENTION : attention
  )

  async function activeAppointmentKeysToday(candidates) {
    const keys = [...new Set(candidates
      .map(({ conversation, cliente }) => phoneKey(cliente?.telefono || conversationPhone(conversation)))
      .filter(Boolean))]
    if (!keys.length) return new Set()
    const result = await clientesPool.query(
      `SELECT DISTINCT c.cliente_telefono
       FROM citas c
       WHERE (c.inicio AT TIME ZONE 'America/Mexico_City')::date=$1::date
         AND c.status_cita IN ('pendiente','finalizada')
         AND right(regexp_replace(c.cliente_telefono, '\\D', '', 'g'), 10)=ANY($2::text[])`,
      [mexicoDateKey(now()), keys],
    )
    return new Set(result.rows.map((row) => phoneKey(row.cliente_telefono)).filter(Boolean))
  }

  async function managerAppointmentForConversation(conversationId) {
    const targetId = Number(conversationId)
    if (!Number.isSafeInteger(targetId) || targetId <= 0) return null
    const candidates = await eligibleManagerAppointments()
    for (const cita of candidates) {
      const resolved = await resolveConversation(cita.cliente_telefono)
      if (resolved.conversationId === targetId) {
        return { citaId: Number(cita.id), ventanaHasta: cita.ventanaHasta }
      }
    }
    return null
  }

  async function readStatesFor(ids, role) {
    if (!ids.length) return new Map()
    const result = await pool.query(
      `SELECT conversation_id::text AS conversation_id,
              leido_hasta_msg_id::text AS leido_hasta_msg_id
       FROM pos_chat_lecturas
       WHERE rol=$1 AND conversation_id=ANY($2::bigint[])`,
      [role, ids],
    )
    return new Map(result.rows.map((row) => [
      Number(row.conversation_id),
      Number(row.leido_hasta_msg_id || 0),
    ]))
  }

  async function attendedStatesFor(ids) {
    if (!ids.length) return new Map()
    const result = await pool.query(
      `SELECT conversation_id::text AS conversation_id, atendida_por, atendida_en,
              deshecha_en
       FROM pos_chat_atendidas
       WHERE conversation_id=ANY($1::bigint[])`,
      [ids],
    )
    return new Map(result.rows.map((row) => [Number(row.conversation_id), row]))
  }

  async function markReadForConversation(conversationId, role, messages) {
    if (!['admin', 'gerente'].includes(role)) return
    const latestIncomingId = messages
      .filter((message) => classifyAuthor(message) === 'cliente' && message?.private !== true)
      .map((message) => Number(message?.id))
      .filter((id) => Number.isSafeInteger(id) && id > 0)
      .reduce((max, id) => Math.max(max, id), 0)
    if (!latestIncomingId) return
    const cacheKey = `${role}:${conversationId}`
    if ((readCursorCache.get(cacheKey) || 0) >= latestIncomingId) return
    await pool.query(
      `INSERT INTO pos_chat_lecturas (rol, conversation_id, leido_hasta_msg_id, leido_en)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (rol, conversation_id) DO UPDATE
       SET leido_hasta_msg_id=GREATEST(
             COALESCE(pos_chat_lecturas.leido_hasta_msg_id, 0),
             EXCLUDED.leido_hasta_msg_id
           ),
           leido_en=now()`,
      [role, conversationId, latestIncomingId],
    )
    readCursorCache.set(cacheKey, latestIncomingId)
  }

  async function persistAttended(conversationId, role) {
    await pool.query(
      `INSERT INTO pos_chat_atendidas
         (conversation_id, atendida_por, atendida_en, deshecha_en, deshecha_por)
       VALUES ($1, $2, now(), NULL, NULL)
       ON CONFLICT (conversation_id) DO UPDATE
       SET atendida_por=EXCLUDED.atendida_por,
           atendida_en=now(),
           deshecha_en=NULL,
           deshecha_por=NULL`,
      [conversationId, role],
    )
  }

  async function clientesByKey(keys) {
    const unique = [...new Set(keys.filter(Boolean))]
    if (!unique.length) return new Map()
    const result = await clientesPool.query(
      `SELECT telefono, nombre, nombre_perfil_whatsapp, id_chatwoot
       FROM usuarios_chatbot
       WHERE right(regexp_replace(telefono, '\\D', '', 'g'), 10) = ANY($1::text[])`,
      [unique]
    )
    return new Map(result.rows.map((row) => [phoneKey(row.telefono), row]))
  }

  async function resolveConversation(telefono) {
    const key = phoneKey(telefono)
    if (!key) throw new ChatError('El teléfono del cliente no es válido.', 400)
    const cached = conversationCache.get(key)
    if (cached && cached.expires > now()) return cached.value

    const cliente = (await clientesByKey([key])).get(key) || null
    const contacts = []
    const knownId = String(cliente?.id_chatwoot ?? '').trim()
    if (/^\d+$/.test(knownId)) {
      try {
        const contact = await chatwoot.getContact(knownId)
        if (phoneKey(contact?.phone_number) === key) contacts.push(contact)
      } catch (error) {
        if (!(error instanceof ChatwootError) || error.status !== 404) throw error
      }
    }
    if (!contacts.length) {
      for (const contact of await chatwoot.searchContacts(key)) {
        if (phoneKey(contact?.phone_number) === key) contacts.push(contact)
      }
    }
    let best = null
    for (const contact of contacts) {
      for (const conversation of await chatwoot.contactConversations(contact.id)) {
        if (!isWhatsappConversation(conversation)) continue
        if (!best || lastActivityMs(conversation) > lastActivityMs(best.conversation)) best = { conversation, contact }
      }
    }
    const value = {
      key,
      cliente,
      contact: best?.contact || contacts[0] || null,
      conversationId: best ? Number(best.conversation.id) : null,
    }
    // Sin conversación se reintenta pronto: el cliente puede escribir en cualquier momento.
    conversationCache.set(key, { value, expires: now() + (value.conversationId ? conversationCacheMs : 30 * 1000) })
    return value
  }

  async function citaParaChat(citaId) {
    const id = Number(citaId)
    if (!Number.isSafeInteger(id) || id <= 0) throw new ChatError('El ID de la cita no es válido.', 400)
    const result = await clientesPool.query(
      `SELECT c.id::text AS id, c.cliente_telefono, c.inicio, c.status_cita,
              u.nombre AS cliente_nombre
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono=c.cliente_telefono
       WHERE c.id=$1 LIMIT 1`,
      [id],
    )
    if (!result.rows.length) throw new ChatError('No se encontró la cita.', 404)
    return result.rows[0]
  }

  async function guardarAuditoria(event) {
    if (!writeAudit) return
    try {
      await writeAudit(event)
    } catch (error) {
      logger.error('No se pudo guardar la auditoría del chat:', error?.code || 'error')
    }
  }

  async function ventanaGerenteParaCita(cita) {
    const instant = now()
    const today = mexicoDateKey(instant)
    const isTargetActiveToday = ['pendiente', 'finalizada'].includes(cita?.status_cita)
      && mexicoDateKey(cita?.inicio) === today
    let eligible = null

    if (isTargetActiveToday) {
      const appointments = await clientesPool.query(
        `SELECT id::text AS id, inicio, status_cita
         FROM citas
         WHERE cliente_telefono=$1
           AND status_cita IN ('pendiente','finalizada')
           AND (inicio AT TIME ZONE 'America/Mexico_City')::date=$2::date`,
        [cita.cliente_telefono, today],
      )
      eligible = findChatEligibleCita({
        citas: appointments.rows,
        now: instant,
        minutes: gerenteChatMinutes,
      })
    }

    if (!eligible) {
      const ventana = isTargetActiveToday
        ? chatWindowForCita(cita.inicio, gerenteChatMinutes)
        : null
      await guardarAuditoria({
        role: 'gerente',
        action: 'bloqueado_ventana',
        citaId: cita.id,
        detail: ventana ? { windowStart: ventana.desde, windowEnd: ventana.hasta } : {},
      })
      throw new ChatError(
        'El chat solo está disponible dentro de la hora anterior y posterior a una cita activa de hoy.',
        403,
        'fuera_de_ventana',
        { ventana },
      )
    }
    return eligible
  }

  async function getChatByAppointment(citaId, { before, role } = {}) {
    const cita = await citaParaChat(citaId)
    let eligible = null
    if (role === 'gerente') eligible = await ventanaGerenteParaCita(cita)

    const result = await getChat(cita.cliente_telefono, { before, role })
    if (role === 'gerente') {
      eligible = await ventanaGerenteParaCita(await citaParaChat(citaId))
      return {
        ...result,
        cliente: { nombre: String(cita.cliente_nombre || '').trim() || 'Cliente sin registro' },
        messages: result.messages.map((message) => message.author === 'cliente'
          ? { ...message, authorName: 'Cliente' }
          : message),
        citaId: Number(cita.id),
        ventana: eligible.ventana,
        servidorAhora: new Date(now()).toISOString(),
      }
    }
    return { ...result, citaId: Number(cita.id) }
  }

  function clienteInfo(resolved) {
    return {
      telefono: resolved.cliente?.telefono || resolved.contact?.phone_number || '',
      nombre: cleanName(resolved.cliente?.nombre) || cleanName(resolved.cliente?.nombre_perfil_whatsapp)
        || cleanName(resolved.contact?.name),
    }
  }

  async function posRepliesFor(messages) {
    const ids = messages.map((message) => Number(message?.id)).filter(Number.isSafeInteger)
    if (!ids.length) return new Map()
    try {
      const result = await pool.query(
        `SELECT chatwoot_message_id::text AS id, sent_by_role AS role
         FROM pos_chat_replies WHERE chatwoot_message_id = ANY($1::bigint[]) AND status = 'enviado'`,
        [ids]
      )
      return new Map(result.rows.map((row) => [Number(row.id), { role: row.role }]))
    } catch (error) {
      logger.error('No se pudo leer la auditoría del chat:', error?.code || 'error')
      return new Map()
    }
  }

  // Últimos mensajes; si en la página más reciente no hay mensajes del cliente,
  // busca unas páginas más atrás para poder calcular la ventana de 24 h.
  async function loadLatestMessages(conversationId) {
    const latest = await chatwoot.listMessages(conversationId)
    let raw = latest
    let lastPage = raw
    for (let guard = 0; guard < MAX_WINDOW_LOOKBACK_PAGES; guard++) {
      if (lastPage.length < MESSAGE_PAGE_SIZE) break
      if (buildConversation(raw).some((item) => item.author === 'cliente')) break
      lastPage = await chatwoot.listMessages(conversationId, { before: minMessageId(raw) })
      raw = [...lastPage, ...raw]
    }
    return { raw, latest, hasMore: lastPage.length >= MESSAGE_PAGE_SIZE }
  }

  // Lo necesario para saber si una conversación requiere atención, a partir de su página más reciente.
  async function attentionHistory(conversationId, latest) {
    const cutoff = now() - ATTENTION_LOOKBACK_MS
    const collected = []
    let batch = latest
    for (let page = 1; batch.length; page++) {
      collected.push(...batch)
      const items = buildConversation(batch)
      // Una respuesta humana apaga todo lo anterior: no hace falta ir más atrás.
      if (items.some((item) => item.author === 'equipo' && !item.private && !item.failed)) break
      if (!items.length || Date.parse(items[0].at || 0) < cutoff) break
      if (batch.length < MESSAGE_PAGE_SIZE || page >= MAX_ATTENTION_PAGES) break
      batch = await chatwoot.listMessages(conversationId, { before: minMessageId(batch) })
    }
    return buildConversation(collected)
  }

  async function readDigest(conversationId, activity, knownLatest) {
    const latest = knownLatest || await chatwoot.listMessages(conversationId)
    const items = buildConversation(latest)
    const incoming = items.filter((item) => item.author === 'cliente' && !item.private).at(-1)
    const human = items.filter((item) => item.author === 'equipo' && !item.private && !item.failed).at(-1)
    const last = items.at(-1)
    const history = activity >= now() - ATTENTION_LOOKBACK_MS ? await attentionHistory(conversationId, latest) : []
    return {
      lastIncomingId: incoming?.id || 0,
      lastIncomingAt: incoming?.at || null,
      lastHumanAt: human?.at || null,
      last: last ? { author: last.author, text: last.text } : null,
      attention: {
        general: detectAttention(history),
        cita: detectAttention(history, { appointmentToday: true }),
      },
    }
  }

  // Resumen de la conversación. Mientras no haya actividad nueva se contesta de memoria. `quick` acepta lo que ya se sabe aunque el
  // último mensaje sea de hace unos segundos.
  async function digestOf(conversation, { quick = false, latest } = {}) {
    const id = Number(conversation.id)
    const known = digests.get(id)
    const activity = Math.max(lastActivityMs(conversation), known?.activity || 0)
    if (known && known.activity === activity) {
      if (known.inflight) return known.inflight
      const settled = known.at - activity >= DIGEST_SETTLE_MS
      if (known.value && (quick || settled || now() - known.at < DIGEST_RECHECK_MS)) return known.value
    }
    const entry = { activity, at: now(), value: null, inflight: null }
    entry.inflight = readDigest(id, activity, latest)
      .then((value) => {
        entry.value = value
        entry.at = now()
        return value
      })
      .catch((error) => {
        if (digests.get(id) === entry) digests.delete(id)
        throw error
      })
      .finally(() => { entry.inflight = null })
    digests.delete(id)
    digests.set(id, entry)
    if (digests.size > MAX_DIGESTS) digests.delete(digests.keys().next().value)
    return entry.inflight
  }

  function attentionIn(digest, conversation, appointmentToday) {
    const cutoff = now() - ATTENTION_LOOKBACK_MS
    const attention = digest.attention[appointmentToday ? 'cita' : 'general']
    if (lastActivityMs(conversation) < cutoff) return NO_ATTENTION
    return attention.needsAttention && Date.parse(attention.since || 0) < cutoff ? NO_ATTENTION : attention
  }

  async function attentionFor(conversation, { appointmentToday = false, latest } = {}) {
    if (!Number.isSafeInteger(Number(conversation?.id))) return NO_ATTENTION
    if (lastActivityMs(conversation) < now() - ATTENTION_LOOKBACK_MS) return NO_ATTENTION
    return attentionIn(await digestOf(conversation, { latest }), conversation, appointmentToday)
  }

  // Cambió la marca de «atendida»: vive en la base del POS, así que solo se recalcula el contador.
  function invalidateSummary() {
    summaryCache = null
    summaryVersion++
  }

  // El equipo acaba de escribir: además hay que volver a leer la lista y esa conversación.
  function invalidate(conversationId) {
    digests.delete(Number(conversationId))
    pages.clear()
    invalidateSummary()
  }

  function messagesWithAttachments(rawMessages, posReplies = new Map()) {
    const rawById = new Map((Array.isArray(rawMessages) ? rawMessages : [])
      .map((message) => [Number(message?.id), message]))
    return buildConversation(rawMessages, posReplies).map((message) => {
      const attachments = rawById.get(message.id)?.attachments
      return {
        ...message,
        attachments: Array.isArray(attachments)
          ? attachments.map((attachment, index) => attachmentMetadata(attachment, index))
          : [],
      }
    })
  }

  async function appointmentAttentionSummary({ role } = {}) {
    if (!['admin', 'gerente'].includes(role)) {
      throw new ChatError('Rol no válido para consultar avisos de citas.', 403)
    }
    const instant = now()
    const today = mexicoDateKey(instant)
    const result = await clientesPool.query(
      `SELECT c.id::text AS id, c.cliente_telefono, c.inicio, c.status_cita
       FROM citas c
       WHERE (c.inicio AT TIME ZONE 'America/Mexico_City')::date=$1::date
         AND c.status_cita IN ('pendiente','finalizada')
       ORDER BY c.inicio`,
      [today],
    )
    const appointments = result.rows.filter((cita) => (
      role === 'admin' || findChatEligibleCita({
        citas: [cita],
        now: instant,
        minutes: gerenteChatMinutes,
      })
    ))
    const phoneKeys = [...new Set(appointments.map((cita) => phoneKey(cita.cliente_telefono)).filter(Boolean))]
    if (phoneKeys.length) await conversationPage(1).catch(() => undefined)
    const attentionByPhone = new Map(await mapLimit(phoneKeys, 4, async (key) => {
      try {
        const resolved = await resolveConversation(key)
        if (!resolved.conversationId) return [key, null]
        let conversation = recents.get(resolved.conversationId)
        if (!conversation) {
          conversation = await chatwoot.getConversation(resolved.conversationId)
          recents.set(resolved.conversationId, conversation)
        }
        const attention = await attentionFor(conversation, { appointmentToday: true })
        if (!attention.needsAttention) return [key, null]
        const attended = await pool.query(
          `SELECT conversation_id, atendida_en
           FROM pos_chat_atendidas
           WHERE conversation_id=$1 AND deshecha_en IS NULL
           LIMIT 1`,
          [resolved.conversationId],
        )
        if (attended.rows.length
          && Date.parse(attended.rows[0].atendida_en || '') >= Date.parse(attention.since || '')) {
          return [key, null]
        }
        return [key, {
          conversationId: resolved.conversationId,
          reason: attention.reason,
          label: attention.label,
          since: attention.since,
        }]
      } catch (error) {
        logger.error('No se pudo calcular el aviso de una cita:', error?.code || error?.name || 'error')
        return [key, null]
      }
    }))

    const currentNow = now()
    return appointments.flatMap((cita) => {
      const key = phoneKey(cita.cliente_telefono)
      const attention = attentionByPhone.get(key)
      if (!attention) return []
      if (role === 'gerente' && !findChatEligibleCita({
        citas: [cita],
        now: currentNow,
        minutes: gerenteChatMinutes,
      })) return []
      return [{
        citaId: Number(cita.id),
        reason: attention.reason,
        label: attention.label,
        since: attention.since,
        conversationId: attention.conversationId,
        ...(role === 'gerente'
          ? { ventanaHasta: chatWindowForCita(cita.inicio, gerenteChatMinutes)?.hasta }
          : {}),
      }]
    })
  }

  async function markAppointmentAttended(citaId, { role } = {}) {
    const cita = await citaParaChat(citaId)
    if (!['admin', 'gerente'].includes(role)) {
      throw new ChatError('Rol no válido para marcar un aviso como atendido.', 403)
    }
    const instant = now()
    if (mexicoDateKey(cita.inicio) !== mexicoDateKey(instant)
      || !['pendiente', 'finalizada'].includes(cita.status_cita)) {
      throw new ChatError('Solo se pueden marcar avisos de citas activas de hoy.', 403)
    }
    if (role === 'gerente') await ventanaGerenteParaCita(cita)
    const resolved = await resolveConversation(cita.cliente_telefono)
    if (!resolved.conversationId) {
      throw new ChatError('Esta cita no tiene una conversación para marcar como atendida.', 404, 'sin_conversacion')
    }
    await persistAttended(resolved.conversationId, role)
    invalidateSummary()
    await guardarAuditoria({
      role,
      action: 'marco_atendida',
      conversationId: resolved.conversationId,
      citaId: cita.id,
    })
    return { ok: true }
  }

  async function undoAppointmentAttended(citaId, { role } = {}) {
    const cita = await citaParaChat(citaId)
    if (!['admin', 'gerente'].includes(role)) {
      throw new ChatError('Rol no válido para deshacer la atención.', 403)
    }
    const instant = now()
    if (mexicoDateKey(cita.inicio) !== mexicoDateKey(instant)
      || !['pendiente', 'finalizada'].includes(cita.status_cita)) {
      throw new ChatError('Solo se puede deshacer la atención de una cita activa de hoy.', 403)
    }
    if (role === 'gerente') await ventanaGerenteParaCita(cita)
    const resolved = await resolveConversation(cita.cliente_telefono)
    if (!resolved.conversationId) {
      throw new ChatError('Esta cita no tiene una conversación para actualizar.', 404, 'sin_conversacion')
    }
    await undoAttendedConversation(resolved.conversationId, { role, citaId: cita.id })
    return { ok: true }
  }

  async function markConversationAttended(conversationId, { role } = {}) {
    const id = Number(conversationId)
    if (!['admin'].includes(role)) {
      throw new ChatError('Esta acción solo está disponible para administración.', 403)
    }
    if (!Number.isSafeInteger(id) || id <= 0) throw new ChatError('El ID de conversación no es válido.', 400)
    await chatwoot.getConversation(id)
    await persistAttended(id, role)
    invalidateSummary()
    await guardarAuditoria({ role, action: 'marco_atendida', conversationId: id })
    return { ok: true }
  }

  async function undoAttendedConversation(conversationId, { role, citaId } = {}) {
    await pool.query(
      `UPDATE pos_chat_atendidas
       SET deshecha_en=now(), deshecha_por=$2
       WHERE conversation_id=$1 AND deshecha_en IS NULL`,
      [conversationId, role],
    )
    invalidateSummary()
    await guardarAuditoria({
      role,
      action: 'deshizo_atendida',
      conversationId,
      ...(citaId ? { citaId } : {}),
    })
    return { ok: true }
  }

  async function undoConversationAttended(conversationId, { role } = {}) {
    const id = Number(conversationId)
    if (role !== 'admin') {
      throw new ChatError('Esta acción solo está disponible para administración.', 403)
    }
    if (!Number.isSafeInteger(id) || id <= 0) throw new ChatError('El ID de conversación no es válido.', 400)
    await undoAttendedConversation(id, { role })
    return { ok: true }
  }

  async function getChat(telefono, { before, role } = {}) {
    const resolved = await resolveConversation(telefono)
    const cliente = clienteInfo(resolved)
    if (!resolved.conversationId) {
      return {
        cliente,
        conversation: null,
        messages: [],
        hasMore: false,
        window: { open: false, lastIncomingAt: null, closesAt: null },
        attention: NO_ATTENTION,
        botPause: { active: false, until: null },
      }
    }
    const conversationId = resolved.conversationId
    const beforeId = Number.parseInt(String(before ?? ''), 10)
    if (Number.isSafeInteger(beforeId) && beforeId > 0) {
      const raw = await chatwoot.listMessages(conversationId, { before: beforeId })
      return {
        cliente,
        conversation: { id: conversationId },
        messages: messagesWithAttachments(raw, await posRepliesFor(raw)),
        hasMore: raw.length >= MESSAGE_PAGE_SIZE,
      }
    }
    let conversation
    try {
      conversation = await chatwoot.getConversation(conversationId)
    } catch (error) {
      if (error instanceof ChatwootError && error.status === 404) conversationCache.delete(resolved.key)
      throw error
    }
    const { raw, latest, hasMore } = await loadLatestMessages(conversationId)
    const messages = messagesWithAttachments(raw, await posRepliesFor(raw))
    let attention = NO_ATTENTION
    try {
      // El chat abierto decide igual que la lista: cita de hoy, visita reciente y la marca «Atendido».
      const key = phoneKey(cliente?.telefono || conversationPhone(conversation))
      const appointmentToday = role === 'gerente' || (await activeAppointmentKeysToday([{ conversation, cliente }]).catch((error) => {
        logger.error('No se pudo revisar si hay cita activa hoy:', error?.code || 'error')
        return new Set()
      })).has(key)
      attention = await attentionFor(conversation, { appointmentToday, latest })
      if (role !== 'gerente' && attention.needsAttention) attention = afterVisit(attention, (await recentVisits([key])).get(key))
      if (attention.needsAttention) {
        const marked = (await attendedStatesFor([Number(conversationId)])).get(Number(conversationId))
        if (marked && !marked.deshecha_en && Date.parse(marked.atendida_en || '') >= Date.parse(attention.since || '')) attention = NO_ATTENTION
      }
    } catch (error) {
      logger.error('No se pudo calcular la atención del chat:', error?.code || 'error')
    }
    if (!before && role) {
      await markReadForConversation(conversationId, role, latest).catch((error) => {
        logger.error('No se pudo actualizar la lectura del chat:', error?.code || 'error')
      })
    }
    return {
      cliente,
      conversation: { id: conversationId, status: conversation?.status || null },
      messages,
      hasMore,
      window: whatsappWindow(messages, now(), conversation?.can_reply),
      attention,
      botPause: botPause(messages, now(), botPauseMinutes),
    }
  }

  async function sendReply({ telefono, content, role, beforeSend, citaId }) {
    const text = String(content ?? '').replace(/\r\n/g, '\n').trim()
    if (!text) throw new ChatError('Escribe un mensaje antes de enviarlo.', 400)
    if (text.length > MAX_MESSAGE_LENGTH) {
      throw new ChatError(`El mensaje es demasiado largo (máximo ${MAX_MESSAGE_LENGTH} caracteres).`, 400)
    }
    if (role !== 'admin' && role !== 'gerente') throw new ChatError('Rol no válido para responder.', 403)
    const key = phoneKey(telefono)
    if (allowlist.size && !allowlist.has(key)) {
      throw new ChatError('En este entorno solo se permite enviar mensajes al número de prueba.', 403, 'fuera_de_lista_de_prueba')
    }
    const resolved = await resolveConversation(telefono)
    if (!resolved.conversationId) {
      throw new ChatError('Este cliente no tiene conversación de WhatsApp en Chatwoot.', 404, 'sin_conversacion')
    }
    const conversationId = resolved.conversationId
    const conversation = await chatwoot.getConversation(conversationId)
    const { raw } = await loadLatestMessages(conversationId)
    const window = whatsappWindow(buildConversation(raw), now(), conversation?.can_reply)
    if (!window.open) {
      throw new ChatError(
        'La ventana de 24 horas de WhatsApp está cerrada: el cliente no ha escrito en las últimas 24 horas, así que WhatsApp no entregaría el mensaje.',
        409,
        'ventana_cerrada'
      )
    }
    if (beforeSend) await beforeSend()

    const audit = await pool.query(
      `INSERT INTO pos_chat_replies (conversation_id, cliente_telefono, sent_by_role, content)
       VALUES ($1, '', $2, '[contenido omitido]') RETURNING id`,
      [conversationId, role]
    )
    const auditId = audit.rows[0].id
    let sent
    try {
      sent = await chatwoot.sendAgentMessage(conversationId, text)
    } catch (error) {
      await pool.query(
        `UPDATE pos_chat_replies SET status='error', error=$2 WHERE id=$1`,
        [auditId, String(error?.code || error?.name || 'error_envio').slice(0, 100)]
      ).catch((auditError) => logger.error('No se pudo marcar el error del chat:', auditError?.code || 'error'))
      throw error
    }
    const messageId = Number(sent?.id)
    await pool.query(
      `UPDATE pos_chat_replies SET status='enviado', chatwoot_message_id=$2, sent_at=now() WHERE id=$1`,
      [auditId, Number.isSafeInteger(messageId) ? messageId : null]
    ).catch((auditError) => logger.error('No se pudo completar la auditoría del chat:', auditError?.code || 'error'))
    await persistAttended(conversationId, role).catch((auditError) => {
      logger.error('No se pudo guardar la atención del chat:', auditError?.code || 'error')
    })
    invalidate(conversationId)

    const response = {
      ok: true,
      message: messagesWithAttachments([sent], new Map([[messageId, { role }]]))[0] || null,
    }
    await guardarAuditoria({ role, action: 'respondio', conversationId, citaId })
    // Si el token pertenece a un usuario que el flujo del bot reconoce como
    // bot (p. ej. "UMBRA Barbería"), el bot NO se pausaría: se avisa.
    if (sent && classifyAuthor(sent) === 'bot') {
      response.warning = 'El mensaje se envió, pero Chatwoot lo registró con un usuario que el bot reconoce como bot; el bot podría no pausarse.'
      logger.error('Chat POS: el mensaje enviado se clasificó como bot. Revisa el usuario del token de Chatwoot.')
    }
    return response
  }

  async function sendAttachmentReply({ telefono, content = '', role, citaId, file, beforeSend } = {}) {
    const text = String(content ?? '').replace(/\r\n/g, '\n').trim()
    if (text.length > MAX_MESSAGE_LENGTH) {
      throw new ChatError(`El mensaje es demasiado largo (máximo ${MAX_MESSAGE_LENGTH} caracteres).`, 400)
    }
    if (role !== 'admin' && role !== 'gerente') throw new ChatError('Rol no válido para responder.', 403)

    let attachment
    try {
      attachment = validateChatUpload(file, { maxUploadBytes })
    } catch (error) {
      throw error
    }
    if (attachment.contentType === 'audio/webm') {
      if (!convertAudio) {
        throw new ChatError('La conversión de audio no está configurada en el servidor.', 503, 'audio_no_configurado')
      }
      try {
        attachment = {
          ...attachment,
          contentType: 'audio/ogg',
          fileName: attachment.fileName.replace(/\.webm$/i, '.ogg'),
          data: await convertAudio(attachment.data),
        }
        attachment.size = attachment.data.byteLength
      } catch {
        throw new ChatError('No se pudo preparar la nota de voz. Intenta grabarla de nuevo.', 422, 'audio_no_convertido')
      }
      if (attachment.size > 16 * 1024 * 1024) {
        throw new ChatError('La nota de voz convertida supera el límite permitido de 16 MB.', 413, 'archivo_demasiado_grande')
      }
    }

    const key = phoneKey(telefono)
    if (allowlist.size && !allowlist.has(key)) {
      throw new ChatError('En este entorno solo se permite enviar archivos al número de prueba.', 403, 'fuera_de_lista_de_prueba')
    }
    const resolved = await resolveConversation(telefono)
    if (!resolved.conversationId) {
      throw new ChatError('Este cliente no tiene conversación de WhatsApp en Chatwoot.', 404, 'sin_conversacion')
    }
    const conversationId = resolved.conversationId
    const conversation = await chatwoot.getConversation(conversationId)
    const { raw } = await loadLatestMessages(conversationId)
    const window = whatsappWindow(buildConversation(raw), now(), conversation?.can_reply)
    if (!window.open) {
      throw new ChatError(
        'La ventana de 24 horas de WhatsApp está cerrada. El cliente debe volver a escribir para habilitar el envío.',
        409,
        'ventana_cerrada',
      )
    }
    if (beforeSend) await beforeSend()

    const audit = await pool.query(
      `INSERT INTO pos_chat_replies (conversation_id, cliente_telefono, sent_by_role, content)
       VALUES ($1, '', $2, '[archivo enviado]') RETURNING id`,
      [conversationId, role],
    )
    const auditId = audit.rows[0].id
    let sent
    try {
      if (typeof chatwoot.sendAgentMessage !== 'function') {
        throw new ChatwootError('El envío de archivos no está disponible en el servidor.', 503)
      }
      sent = await chatwoot.sendAgentMessage(conversationId, text, { attachments: [attachment] })
    } catch (error) {
      await pool.query(
        `UPDATE pos_chat_replies SET status='error', error=$2 WHERE id=$1`,
        [auditId, String(error?.code || error?.name || 'error_envio').slice(0, 100)],
      ).catch((auditError) => logger.error('No se pudo marcar el error del archivo:', auditError?.code || 'error'))
      throw error
    }
    const messageId = Number(sent?.id)
    await pool.query(
      `UPDATE pos_chat_replies SET status='enviado', chatwoot_message_id=$2, sent_at=now() WHERE id=$1`,
      [auditId, Number.isSafeInteger(messageId) ? messageId : null],
    ).catch((auditError) => logger.error('No se pudo completar la auditoría del archivo:', auditError?.code || 'error'))
    await persistAttended(conversationId, role).catch((auditError) => {
      logger.error('No se pudo guardar la atención del chat:', auditError?.code || 'error')
    })
    invalidate(conversationId)
    await guardarAuditoria({
      role,
      action: 'envio_archivo',
      conversationId,
      ...(citaId ? { citaId } : {}),
      detail: { type: attachment.type, size: attachment.size },
    })
    return {
      ok: true,
      message: messagesWithAttachments([sent], new Map([[messageId, { role }]]))[0] || null,
    }
  }

  async function sendAttachmentByAppointment(citaId, { content, file, role } = {}) {
    const cita = await citaParaChat(citaId)
    if (role === 'gerente') await ventanaGerenteParaCita(cita)
    return sendAttachmentReply({
      telefono: cita.cliente_telefono,
      content,
      file,
      role,
      citaId: cita.id,
      beforeSend: role === 'gerente'
        ? async () => ventanaGerenteParaCita(await citaParaChat(citaId))
        : undefined,
    })
  }

  function validAttachmentReference(messageId, index) {
    const id = Number(messageId)
    const attachmentIndex = Number(index)
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(attachmentIndex) || attachmentIndex < 0) {
      throw new ChatError('La referencia del archivo no es válida.', 400)
    }
    if (id >= Number.MAX_SAFE_INTEGER) throw new ChatError('La referencia del archivo no es válida.', 400)
    return { id, attachmentIndex }
  }

  async function fetchConversationAttachment(conversationId, messageId, index, { range } = {}) {
    if (typeof chatwoot.fetchAttachment !== 'function') {
      throw new ChatError('La consulta de archivos no está configurada en el servidor.', 503)
    }
    const reference = validAttachmentReference(messageId, index)
    const messages = await chatwoot.listMessages(conversationId, { before: reference.id + 1 })
    const message = messages.find((item) => Number(item?.id) === reference.id)
    const attachment = message?.attachments?.[reference.attachmentIndex]
    const source = attachment?.data_url || attachment?.download_url
    if (!source) throw new ChatError('No se encontró el archivo solicitado.', 404)
    const response = await chatwoot.fetchAttachment(source, { range })
    return {
      response,
      metadata: attachmentMetadata(attachment, reference.attachmentIndex),
    }
  }

  async function getChatAttachment(telefono, messageId, index, { role, range } = {}) {
    if (role !== 'admin') throw new ChatError('Esta ruta solo está disponible para administración.', 403)
    const resolved = await resolveConversation(telefono)
    if (!resolved.conversationId) throw new ChatError('No se encontró la conversación.', 404)
    return fetchConversationAttachment(resolved.conversationId, messageId, index, { range })
  }

  async function getChatAttachmentByAppointment(citaId, messageId, index, { role, range } = {}) {
    const cita = await citaParaChat(citaId)
    if (role === 'gerente') await ventanaGerenteParaCita(cita)
    else if (role !== 'admin') throw new ChatError('Rol no válido para consultar el archivo.', 403)
    const resolved = await resolveConversation(cita.cliente_telefono)
    if (!resolved.conversationId) throw new ChatError('No se encontró la conversación.', 404)
    const result = await fetchConversationAttachment(resolved.conversationId, messageId, index, { range })
    if (role === 'gerente') await ventanaGerenteParaCita(await citaParaChat(citaId))
    return result
  }

  // `fresh` espera la lista al día; sin él, contesta al instante con lo último conocido y avisa con `actualizando`.
  async function inbox({ page, query = '', filter = 'todas', role = 'admin', fresh = false } = {}) {
    const pageNumber = Math.min(Math.max(Number.parseInt(String(page ?? '1'), 10) || 1, 1), 50)
    const search = String(query ?? '').trim()
    const manager = role === 'gerente'
    if (manager && looksLikePhoneQuery(search)) {
      return { items: [], page: pageNumber, hasMore: false }
    }

    let candidates = []
    let sourceHasMore = false
    let refreshing = false
    if (manager) {
      const appointments = await eligibleManagerAppointments()
      const normalizedSearch = normalizeNameSearch(search)
      const eligibleAppointments = normalizedSearch
        ? appointments.filter((cita) => normalizeNameSearch(cita.cliente_nombre).includes(normalizedSearch))
        : appointments
      const resolved = await mapLimit(eligibleAppointments, 4, async (cita) => {
        try {
          const found = await resolveConversation(cita.cliente_telefono)
          if (!found.conversationId) return null
          const conversation = await chatwoot.getConversation(found.conversationId)
          return {
            conversation,
            citaId: Number(cita.id),
            ventanaHasta: cita.ventanaHasta,
            cliente: { nombre: cleanName(cita.cliente_nombre) || 'Cliente sin registro' },
          }
        } catch (error) {
          logger.error('No se pudo cargar una conversación elegible del gerente:', error?.code || error?.name || 'error')
          return null
        }
      })
      const byConversation = new Map()
      for (const candidate of resolved.filter(Boolean)) {
        const id = Number(candidate.conversation.id)
        if (!byConversation.has(id)) byConversation.set(id, candidate)
      }
      candidates = [...byConversation.values()]
      sourceHasMore = candidates.length > pageNumber * INBOX_PAGE_SIZE
    } else if (search) {
      const queryDigits = phoneKey(search)
      let registered = []
      try {
        if (looksLikePhoneQuery(search) && queryDigits) {
          const result = await clientesPool.query(
            `SELECT telefono, nombre, nombre_perfil_whatsapp, id_chatwoot
             FROM usuarios_chatbot
             WHERE right(regexp_replace(telefono, '\\D', '', 'g'), 10)=$1
             LIMIT 100`,
            [queryDigits],
          )
          registered = result.rows
        } else {
          const normalized = normalizeNameSearch(search)
          if (normalized) {
            const pattern = `%${normalized.replace(/[\\%_]/g, '\\$&')}%`
            const result = await clientesPool.query(
              `SELECT telefono, nombre, nombre_perfil_whatsapp, id_chatwoot
               FROM usuarios_chatbot
               WHERE translate(lower(coalesce(nombre,'')), 'áéíóúüñ', 'aeiouun') LIKE $1 ESCAPE '\\'
                  OR translate(lower(coalesce(nombre_perfil_whatsapp,'')), 'áéíóúüñ', 'aeiouun') LIKE $1 ESCAPE '\\'
               ORDER BY nombre NULLS LAST
               LIMIT 100`,
              [pattern],
            )
            registered = result.rows
          }
        }
      } catch (error) {
        logger.error('No se pudo buscar el contacto del chat:', error?.code || 'error')
      }

      const resolved = await mapLimit(registered, 4, async (cliente) => {
        try {
          const found = await resolveConversation(cliente.telefono)
          if (!found.conversationId) return null
          const conversation = await chatwoot.getConversation(found.conversationId)
          return { conversation, cliente }
        } catch {
          return null
        }
      })
      candidates = resolved.filter(Boolean)

      if (!looksLikePhoneQuery(search)) {
        try {
          const contacts = await chatwoot.searchContacts(search)
          for (const contact of contacts) {
            if (!phoneKey(contact?.phone_number)) continue
            for (const conversation of await chatwoot.contactConversations(contact.id)) {
              if (!isWhatsappConversation(conversation)) continue
              const id = Number(conversation.id)
              if (candidates.some((candidate) => Number(candidate.conversation.id) === id)) continue
              candidates.push({
                conversation,
                cliente: {
                  telefono: contact.phone_number,
                  nombre: '',
                  nombre_perfil_whatsapp: contact.name || '',
                },
              })
            }
          }
        } catch {
          // La búsqueda registrada sigue disponible si Chatwoot no responde.
        }
      }
      sourceHasMore = candidates.length > pageNumber * INBOX_PAGE_SIZE
    } else if (filter === 'por-atender') {
      // Quien pide atención puede llevar días sin escribir: se busca en todas las conversaciones recientes, no solo en una página.
      const conAviso = (await mapLimit(await recentConversations(), 4, async (conversation) => {
        try {
          const { attention } = await digestOf(conversation, { quick: !fresh })
          return attention.general.needsAttention || attention.cita.needsAttention ? conversation : null
        } catch (error) {
          logger.error('No se pudo leer una conversación que pide atención:', error?.code || 'error')
          return null
        }
      })).filter(Boolean)
      let clientes = new Map()
      try {
        clientes = await clientesByKey(conAviso.map((conversation) => phoneKey(conversationPhone(conversation))))
      } catch (error) {
        logger.error('No se pudieron leer los nombres de clientes del chat:', error?.code || 'error')
      }
      candidates = conAviso.map((conversation) => ({ conversation, cliente: clientes.get(phoneKey(conversationPhone(conversation))) || null }))
    } else {
      const { raw, stale } = await conversationPage(pageNumber, pageNumber === 1
        ? { staleOk: !fresh }
        : { maxAgeMs: OLDER_PAGES_MS })
      refreshing = stale
      const conversations = raw.filter(isWhatsappConversation)
      let clientes = new Map()
      try {
        clientes = await clientesByKey(conversations.map((conversation) => phoneKey(conversationPhone(conversation))))
      } catch (error) {
        logger.error('No se pudieron leer los nombres de clientes del chat:', error?.code || 'error')
      }
      candidates = conversations.map((conversation) => ({
        conversation,
        cliente: clientes.get(phoneKey(conversationPhone(conversation))) || null,
      }))
      sourceHasMore = raw.length >= INBOX_PAGE_SIZE
    }

    const unique = new Map()
    for (const candidate of candidates) {
      const id = Number(candidate.conversation?.id)
      if (Number.isSafeInteger(id) && id > 0 && !unique.has(id)) unique.set(id, candidate)
    }
    const candidateValues = [...unique.values()]
    const appointmentKeys = manager ? new Set(candidateValues.map(({ conversation, cliente }) => (
      phoneKey(cliente?.telefono || conversationPhone(conversation))
    ))) : await activeAppointmentKeysToday(candidateValues).catch((error) => {
      logger.error('No se pudo revisar si hay cita activa hoy:', error?.code || 'error')
      return new Set()
    })
    const baseItems = await mapLimit(candidateValues, 4, async (candidate) => {
      const { conversation, cliente, citaId, ventanaHasta } = candidate
      const conversationId = Number(conversation.id)
      let digest = EMPTY_DIGEST
      try {
        digest = await digestOf(conversation, { quick: !fresh })
      } catch (error) {
        logger.error('No se pudo leer una conversación de la bandeja:', error?.code || 'error')
      }
      const lastItem = conversation.last_non_activity_message
        ? buildConversation([conversation.last_non_activity_message])[0]
        : digest.last
      const contactKey = phoneKey(cliente?.telefono || conversationPhone(conversation))
      const attention = attentionIn(digest, conversation, appointmentKeys.has(contactKey))
      return {
        conversationId,
        ...(manager ? { citaId, ventanaHasta } : { telefono: cliente?.telefono || conversationPhone(conversation) }),
        nombre: manager
          ? cliente?.nombre || 'Cliente sin registro'
          : cleanName(cliente?.nombre) || 'Cliente sin registro',
        ...(!manager ? {
          nombrePerfilWhatsapp: cleanName(cliente?.nombre_perfil_whatsapp)
            || cleanName(conversation.meta?.sender?.name),
        } : {}),
        lastActivityAt: lastActivityMs(conversation) ? new Date(lastActivityMs(conversation)).toISOString() : null,
        lastMessage: lastItem ? { author: lastItem.author, text: previewText(lastItem.text) } : null,
        lastIncomingId: digest.lastIncomingId,
        lastIncomingAt: digest.lastIncomingAt,
        lastHumanAt: digest.lastHumanAt,
        attention,
      }
    })

    if (!manager) {
      const keyOf = (item) => phoneKey(item.telefono)
      const visits = await recentVisits(baseItems.filter((item) => item.attention.needsAttention).map(keyOf))
      for (const item of baseItems) item.attention = afterVisit(item.attention, visits.get(keyOf(item)))
    }

    const ids = baseItems.map((item) => item.conversationId)
    const [readCursors, attended] = await Promise.all([
      readStatesFor(ids, role),
      attendedStatesFor(ids),
    ])
    const items = baseItems.map((item) => {
      const attendedRow = attended.get(item.conversationId)
      const manualMarkActive = Boolean(attendedRow && !attendedRow.deshecha_en)
      const markIsAfterSignal = manualMarkActive
        && (!item.attention.needsAttention
          || Date.parse(attendedRow.atendida_en || '') >= Date.parse(item.attention.since || ''))
      const needsAttention = item.attention.needsAttention && !markIsAfterSignal
      const repliedAfterCustomer = Boolean(item.lastHumanAt && item.lastIncomingAt
        && Date.parse(item.lastHumanAt) > Date.parse(item.lastIncomingAt))
      const unread = item.lastIncomingId > (readCursors.get(item.conversationId) || 0)
      const attendedStatus = markIsAfterSignal || repliedAfterCustomer
      return {
        ...item,
        unread,
        attended: attendedStatus,
        markedAttended: markIsAfterSignal,
        attention: needsAttention ? item.attention : NO_ATTENTION,
      }
    })
    const filtered = items.filter((item) => {
      if (filter === 'sin-leer') return item.unread
      if (filter === 'por-atender') return item.attention.needsAttention
      if (filter === 'atendidas') return item.attended
      return true
    }).sort((a, b) => (Date.parse(b.lastActivityAt || '') || 0) - (Date.parse(a.lastActivityAt || '') || 0))
    const start = (pageNumber - 1) * INBOX_PAGE_SIZE
    const pageItems = manager || search ? filtered.slice(start, start + INBOX_PAGE_SIZE) : filtered
    const hasMore = manager || search ? filtered.length > start + INBOX_PAGE_SIZE : sourceHasMore
    return { items: pageItems, page: pageNumber, hasMore, ...(refreshing ? { actualizando: true } : {}) }
  }

  async function attentionSummary() {
    if (summaryCache && summaryCache.expires > now()) return summaryCache.value
    if (summaryInflight) return summaryInflight
    summaryInflight = (async () => {
      const version = summaryVersion
      const results = await mapLimit(await recentConversations(), 4, async (conversation) => {
        try {
          return { conversation, attention: await attentionFor(conversation) }
        } catch (error) {
          logger.error('No se pudo calcular la atención de una conversación:', error?.code || 'error')
          return { conversation, attention: NO_ATTENTION }
        }
      })
      const pending = results.filter(({ attention }) => attention.needsAttention).map(({ conversation, attention }) => ({
        conversationId: Number(conversation.id),
        telefonoKey: phoneKey(conversationPhone(conversation)),
        reason: attention.reason,
        label: attention.label,
        since: attention.since,
      }))
      const visits = await recentVisits(pending.map((item) => item.telefonoKey))
      const attended = await attendedStatesFor(pending.map((item) => item.conversationId))
      const active = pending.filter((item) => {
        if (!afterVisit({ ...item, needsAttention: true }, visits.get(item.telefonoKey)).needsAttention) return false
        const marked = attended.get(item.conversationId)
        if (!marked || marked.deshecha_en) return true
        return Date.parse(marked.atendida_en || '') < Date.parse(item.since || '')
      })
      const value = { count: active.length, items: active }
      if (version === summaryVersion) summaryCache = { value, expires: now() + summaryCacheMs }
      return value
    })().finally(() => {
      summaryInflight = null
    })
    return summaryInflight
  }

  // Mantiene la lista y los resúmenes al día aunque nadie tenga el POS abierto, para que la primera entrada también sea inmediata.
  // Cuesta una consulta a Chatwoot por minuto, y nada si el POS ya la está haciendo.
  function keepWarm({ everyMs = 60 * 1000, startMs = 2 * 1000 } = {}) {
    let running = false
    let started = false
    const step = async () => {
      if (running) return
      running = true
      try {
        if (!started) {
          await attentionSummary()
          started = true
        }
        const { raw } = await conversationPage(1, { maxAgeMs: everyMs / 2 })
        await mapLimit(raw.filter(isWhatsappConversation), 2, (conversation) => digestOf(conversation).catch(() => null))
      } catch (error) {
        logger.error('No se pudo adelantar la lectura de los chats:', error?.code || error?.name || 'error')
      } finally {
        running = false
      }
    }
    const first = setTimeout(step, startMs)
    const timer = setInterval(step, everyMs)
    first.unref?.()
    timer.unref?.()
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }

  async function sendReplyByAppointment(citaId, { content, role } = {}) {
    const cita = await citaParaChat(citaId)
    if (role === 'gerente') await ventanaGerenteParaCita(cita)
    return sendReply({
      telefono: cita.cliente_telefono,
      content,
      role,
      citaId: cita.id,
      beforeSend: role === 'gerente'
        ? async () => ventanaGerenteParaCita(await citaParaChat(citaId))
        : undefined,
    })
  }

  return {
    getChat,
    getChatByAppointment,
    sendReply,
    sendReplyByAppointment,
    sendAttachmentReply,
    sendAttachmentByAppointment,
    getChatAttachment,
    getChatAttachmentByAppointment,
    inbox,
    keepWarm,
    attentionSummary,
    appointmentAttentionSummary,
    markAppointmentAttended,
    undoAppointmentAttended,
    markConversationAttended,
    undoConversationAttended,
    managerAppointmentForConversation,
    resolveConversation,
  }
}
