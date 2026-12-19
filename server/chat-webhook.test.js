import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  chatwootWebhookEvent,
  createChatwootWebhookHandler,
  verifyChatwootWebhook,
} from './chat-webhook.js'

const SECRET = 'secreto-sintetico-de-prueba-de-32-bytes'
const NOW = 1_800_000_000_000
const BODY = Buffer.from(JSON.stringify({
  event: 'message_created',
  conversation: { id: 84 },
  content: 'texto sintético no difundible',
}))
const TIMESTAMP = String(NOW / 1000)
const signature = (body = BODY, timestamp = TIMESTAMP) => crypto
  .createHmac('sha256', SECRET)
  .update(timestamp)
  .update('.')
  .update(body)
  .digest('hex')

test('acepta firma HMAC válida con el cuerpo original y rechaza firma incorrecta', () => {
  assert.equal(verifyChatwootWebhook({
    secret: SECRET, signature: signature(), timestamp: TIMESTAMP, body: BODY, now: NOW,
  }), true)
  assert.equal(verifyChatwootWebhook({
    secret: SECRET, signature: '0'.repeat(64), timestamp: TIMESTAMP, body: BODY, now: NOW,
  }), false)
})

test('rechaza firmas con marca de tiempo vieja, malformada o secreto débil', () => {
  assert.equal(verifyChatwootWebhook({
    secret: SECRET, signature: signature(), timestamp: String((NOW - 6 * 60_000) / 1000), body: BODY, now: NOW,
  }), false)
  assert.equal(verifyChatwootWebhook({
    secret: SECRET, signature: signature(), timestamp: 'ayer', body: BODY, now: NOW,
  }), false)
  assert.equal(verifyChatwootWebhook({
    secret: 'corto', token: 'corto', body: BODY, now: NOW,
  }), false)
})

test('acepta la clave de ruta solo como alternativa sin firma', () => {
  assert.equal(verifyChatwootWebhook({ secret: SECRET, token: SECRET, body: BODY }), true)
  assert.equal(verifyChatwootWebhook({ secret: SECRET, token: 'incorrecto', body: BODY }), false)
})

test('normaliza únicamente eventos útiles con ID de conversación', () => {
  assert.deepEqual(chatwootWebhookEvent({ event: 'message_created', conversation: { id: 84 }, content: 'no transmitir' }), {
    type: 'message_created',
    conversationId: 84,
  })
  assert.equal(chatwootWebhookEvent({ event: 'message_created', conversation: { id: 'inválido' } }), null)
  assert.equal(chatwootWebhookEvent({ event: 'mensaje_inventado', conversation: { id: 84 } }), null)
})

test('el handler no registra el cuerpo y responde rápido tras publicar un evento mínimo', () => {
  const published = []
  const handler = createChatwootWebhookHandler({
    secret: SECRET,
    broker: { publish: (event) => published.push(event) },
    now: () => NOW,
  })
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this },
  }
  const req = {
    params: { token: 'incorrecto' },
    body: BODY,
    get(name) {
      if (name === 'x-chatwoot-signature') return signature()
      if (name === 'x-chatwoot-timestamp') return TIMESTAMP
      return undefined
    },
  }
  handler(req, response)
  assert.equal(response.statusCode, 200)
  assert.deepEqual(published, [{ type: 'message_created', conversationId: 84 }])
  assert.equal(JSON.stringify(response.body).includes('texto sintético'), false)
})
