import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatwootClient } from './chatwoot-client.js'

test('envía archivos como multipart de agente humano sin umbra_bot', async () => {
  const requests = []
  const client = createChatwootClient({
    baseUrl: 'http://chatwoot:3000',
    accountId: 1,
    token: 'token-falso-de-prueba',
    fetchImpl: async (url, options) => {
      requests.push({ url, options })
      return { ok: true, status: 200, json: async () => ({ id: 91 }) }
    },
  })
  await client.sendAgentMessage(500, 'Aquí está', {
    attachments: [{
      fileName: 'recibo.pdf',
      contentType: 'application/pdf',
      data: Buffer.from('%PDF'),
    }],
  })

  const [{ options }] = requests
  assert.equal(options.headers.api_access_token, 'token-falso-de-prueba')
  assert.equal('Content-Type' in options.headers, false)
  assert.ok(options.body instanceof FormData)
  assert.equal(options.body.get('content'), 'Aquí está')
  assert.equal(options.body.get('message_type'), 'outgoing')
  assert.equal(options.body.get('private'), 'false')
  assert.equal(options.body.get('attachments[]').name, 'recibo.pdf')
  assert.doesNotMatch([...options.body.entries()].map(([key, value]) => `${key}:${value}`).join(' '), /umbra_bot/)
})

test('restringe el origen del adjunto, reescribe el host público autorizado y propaga Range', async () => {
  const calls = []
  const client = createChatwootClient({
    baseUrl: 'http://chatwoot:3000',
    attachmentPublicUrl: 'https://chatwoot-public.test',
    accountId: 1,
    token: 'token-falso-de-prueba',
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options })
      return {
        ok: true,
        status: 206,
        headers: new Headers({ 'content-type': 'video/mp4', 'content-range': 'bytes 0-1/2' }),
        body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.close() } }),
      }
    },
  })

  const response = await client.fetchAttachment('https://chatwoot-public.test/rails/archivo', { range: 'bytes=0-1' })
  assert.equal(response.status, 206)
  assert.equal(calls[0].url, 'http://chatwoot:3000/rails/archivo')
  assert.equal(calls[0].options.headers.Range, 'bytes=0-1')
  assert.equal(calls[0].options.headers.api_access_token, 'token-falso-de-prueba')
  assert.equal(calls[0].options.redirect, 'manual')
  await assert.rejects(
    client.fetchAttachment('https://origen-no-autorizado.test/archivo'),
    (error) => error.status === 400,
  )
  assert.equal(calls.length, 1)
})

test('no sigue redirecciones del adjunto que podrían exponer el token de Chatwoot', async () => {
  let requestOptions
  const client = createChatwootClient({
    baseUrl: 'http://chatwoot:3000',
    accountId: 1,
    token: 'token-falso-de-prueba',
    fetchImpl: async (_url, options) => {
      requestOptions = options
      return { ok: false, status: 302 }
    },
  })

  await assert.rejects(
    client.fetchAttachment('http://chatwoot:3000/rails/archivo'),
    (error) => error.status === 502,
  )
  assert.equal(requestOptions.redirect, 'manual')
  assert.equal(requestOptions.headers.api_access_token, 'token-falso-de-prueba')
})
