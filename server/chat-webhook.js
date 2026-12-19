import crypto from 'node:crypto'

const WEBHOOK_EVENTS = new Set([
  'message_created',
  'message_updated',
  'conversation_updated',
  'conversation_status_changed',
])
const MAX_TIMESTAMP_AGE_MS = 5 * 60 * 1000

function safeEqual(left, right) {
  const leftBytes = Buffer.from(String(left ?? ''))
  const rightBytes = Buffer.from(String(right ?? ''))
  return leftBytes.length > 0
    && leftBytes.length === rightBytes.length
    && crypto.timingSafeEqual(leftBytes, rightBytes)
}

function timestampMs(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,16}$/.test(text)) return null
  const number = Number(text)
  if (!Number.isSafeInteger(number)) return null
  return number < 1_000_000_000_000 ? number * 1000 : number
}

export function verifyChatwootWebhook({
  secret,
  token,
  signature,
  timestamp,
  body,
  now = Date.now(),
  maxAgeMs = MAX_TIMESTAMP_AGE_MS,
} = {}) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) return false
  const rawBody = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''))

  if (signature !== undefined && signature !== null && String(signature).trim()) {
    const signedAt = timestampMs(timestamp)
    if (signedAt === null || Math.abs(now - signedAt) > maxAgeMs) return false
    const supplied = String(signature).trim().replace(/^sha256=/i, '').toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(supplied)) return false
    const expected = crypto.createHmac('sha256', secret)
      .update(String(timestamp))
      .update('.')
      .update(rawBody)
      .digest('hex')
    return safeEqual(supplied, expected)
  }

  // Alternativa para versiones de Chatwoot que no firman webhooks.
  return safeEqual(token, secret)
}

export function chatwootWebhookEvent(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const type = String(payload.event ?? '')
  if (!WEBHOOK_EVENTS.has(type)) return null

  const conversationId = Number(
    payload.conversation?.id
      ?? payload.message?.conversation_id
      ?? payload.conversation_id,
  )
  if (!Number.isSafeInteger(conversationId) || conversationId <= 0) return null
  return { type, conversationId }
}

export function createChatwootWebhookHandler({ secret, broker, now = Date.now } = {}) {
  return (req, res) => {
    if (!secret || Buffer.byteLength(String(secret)) < 32) {
      return res.status(503).json({ error: 'El webhook de Chatwoot aún no está configurado.' })
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('')
    const authorized = verifyChatwootWebhook({
      secret: String(secret),
      token: req.params?.token,
      signature: req.get?.('x-chatwoot-signature'),
      timestamp: req.get?.('x-chatwoot-timestamp'),
      body: rawBody,
      now: now(),
    })
    if (!authorized) return res.status(401).json({ error: 'No autorizado.' })

    let payload
    try {
      payload = JSON.parse(rawBody.toString('utf8'))
    } catch {
      return res.status(400).json({ error: 'El cuerpo del webhook no es JSON válido.' })
    }
    const event = chatwootWebhookEvent(payload)
    if (event) broker?.publish(event)
    return res.status(200).json({ ok: true })
  }
}
