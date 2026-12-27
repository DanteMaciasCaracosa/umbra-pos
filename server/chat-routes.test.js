import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequirePin } from './auth.js'
import { chatErrorResponse, registerChatRoutes } from './chat-routes.js'
import { ChatError } from './chat-service.js'
import { ChatwootError } from './chatwoot-client.js'
import { ChatMediaError } from './chat-media.js'

// Router mínimo compatible con express (get/post con middlewares en cadena).
function fakeRouter() {
  const routes = []
  const add = (method) => (path, ...handlers) => routes.push({ method, path, handlers })
  return { routes, get: add('GET'), post: add('POST'), delete: add('DELETE') }
}

function matchPath(pattern, path) {
  const names = []
  const regex = new RegExp(`^${pattern.replace(/:[^/]+/g, (name) => { names.push(name.slice(1)); return '([^/]+)' })}$`)
  const match = regex.exec(path)
  if (!match) return null
  return Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1])]))
}

const requirePin = createRequirePin(() => ({ adminPin: 'pin-admin', gerentePin: 'pin-gerente' }))

async function call(router, method, path, { pin, body, query = {}, headers = {} } = {}) {
  const route = router.routes.find((candidate) => candidate.method === method && matchPath(candidate.path, path))
  assert.ok(route, `ruta ${method} ${path} no registrada`)
  const closeHandlers = []
  const req = {
    headers: { ...headers, ...(pin ? { 'x-umbra-pin': pin } : {}) },
    params: matchPath(route.path, path),
    body,
    query,
    get(name) { return this.headers[name.toLowerCase()] },
  }
  const responseCloseHandlers = []
  const res = {
    statusCode: 200,
    body: undefined,
    headers: {},
    chunks: [],
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
    set(headers) { Object.assign(this.headers, headers); return this },
    flushHeaders() {},
    write(chunk) { this.chunks.push(String(chunk)); return true },
    end() { this.ended = true; return this },
    on(name, handler) { if (name === 'close') responseCloseHandlers.push(handler); return this },
    close() { for (const handler of responseCloseHandlers) handler() },
  }
  // Igual que en index.js: el router /api/admin valida el PIN antes que todo.
  const chain = [requirePin, ...route.handlers]
  let index = 0
  const next = async () => {
    const handler = chain[index++]
    if (handler) await handler(req, res, next)
  }
  await next()
  return { ...res, req, close: () => res.close() }
}

function fakeService() {
  const calls = []
  return {
    calls,
    async attentionSummary() { calls.push(['attentionSummary']); return { count: 0, items: [] } },
    async appointmentAttentionSummary(args) { calls.push(['appointmentAttentionSummary', args]); return [] },
    async markAppointmentAttended(citaId, args) { calls.push(['markAppointmentAttended', citaId, args]); return { ok: true } },
    async undoAppointmentAttended(citaId, args) { calls.push(['undoAppointmentAttended', citaId, args]); return { ok: true } },
    async getChat(telefono, args) { calls.push(['getChat', telefono, args]); return { messages: [] } },
    async sendReply(args) { calls.push(['sendReply', args]); return { ok: true } },
    async getChatByAppointment(citaId, args) { calls.push(['getChatByAppointment', citaId, args]); return { messages: [] } },
    async sendReplyByAppointment(citaId, args) { calls.push(['sendReplyByAppointment', citaId, args]); return { ok: true } },
    async markConversationAttended(conversationId, args) { calls.push(['markConversationAttended', conversationId, args]); return { ok: true } },
    async undoConversationAttended(conversationId, args) { calls.push(['undoConversationAttended', conversationId, args]); return { ok: true } },
    async managerAppointmentForConversation(conversationId) { calls.push(['managerAppointmentForConversation', conversationId]); return null },
    async inbox(args) { calls.push(['inbox', args]); return { items: [], page: 1, hasMore: false } },
    async sendAttachmentReply(args) { calls.push(['sendAttachmentReply', args]); return { ok: true } },
    async sendAttachmentByAppointment(citaId, args) { calls.push(['sendAttachmentByAppointment', citaId, args]); return { ok: true } },
    async getChatAttachment(telefono, messageId, index, args) {
      calls.push(['getChatAttachment', telefono, messageId, index, args])
      return {
        response: {
          status: 206,
          headers: new Headers({ 'content-type': 'image/jpeg', 'content-range': 'bytes 0-1/4' }),
          body: null,
        },
        metadata: { fileName: 'foto-sintetica.jpg', contentType: 'image/jpeg' },
      }
    },
    async getChatAttachmentByAppointment(citaId, messageId, index, args) {
      calls.push(['getChatAttachmentByAppointment', citaId, messageId, index, args])
      return {
        response: {
          status: 206,
          headers: new Headers({ 'content-type': 'image/jpeg', 'content-range': 'bytes 0-1/4' }),
          body: null,
        },
        metadata: { fileName: 'foto-sintetica.jpg', contentType: 'image/jpeg' },
      }
    },
  }
}

test('sin PIN válido ninguna ruta del chat responde', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerChatRoutes(router, service)
  for (const [method, path] of [
    ['GET', '/chat'],
    ['GET', '/chat/eventos'],
    ['GET', '/chat/atencion'],
    ['GET', '/chat/atencion/citas'],
    ['POST', '/chat/cita/42/atendida'],
    ['GET', '/chat/%2B5214431313805'],
    ['POST', '/chat/%2B5214431313805/mensajes'],
  ]) {
    assert.equal((await call(router, method, path)).statusCode, 401)
    assert.equal((await call(router, method, path, { pin: 'incorrecto' })).statusCode, 401)
  }
  assert.equal(service.calls.length, 0)
})

test('admin y gerente pueden ver el chat y responder (permiso por rol)', async () => {
  for (const [pin, role] of [['pin-admin', 'admin'], ['pin-gerente', 'gerente']]) {
    const router = fakeRouter()
    const service = fakeService()
    registerChatRoutes(router, service)
    assert.equal((await call(router, 'GET', '/chat', { pin, query: { page: '2' } })).statusCode, 200)
    assert.deepEqual(service.calls.find(([name]) => name === 'inbox'), ['inbox', {
      page: '2', query: undefined, filter: undefined, role, fresh: false,
    }])
    assert.equal((await call(router, 'GET', '/chat/atencion', { pin })).statusCode, 200)
    assert.equal((await call(router, 'GET', '/chat/atencion/citas', { pin })).statusCode, 200)
    assert.deepEqual(service.calls.at(-1), ['appointmentAttentionSummary', { role }])
    assert.equal((await call(router, 'POST', '/chat/cita/42/atendida', { pin })).statusCode, 200)
    assert.deepEqual(service.calls.at(-1), ['markAppointmentAttended', '42', { role }])
    assert.equal((await call(router, 'DELETE', '/chat/cita/42/atendida', { pin })).statusCode, 200)
    assert.deepEqual(service.calls.at(-1), ['undoAppointmentAttended', '42', { role }])
    assert.equal((await call(router, 'GET', '/chat/%2B5214431313805', { pin })).statusCode, 200)
    const sent = await call(router, 'POST', '/chat/%2B5214431313805/mensajes', { pin, body: { content: 'Hola', role: 'admin' } })
    assert.equal(sent.statusCode, 200)
    // El rol de auditoría lo pone el servidor desde el PIN, no el cuerpo de la petición.
    assert.deepEqual(service.calls.at(-1), ['sendReply', { telefono: '+5214431313805', content: 'Hola', role }])
    assert.deepEqual(service.calls.find(([name]) => name === 'getChat'), [
      'getChat', '+5214431313805', { before: undefined, role },
    ])
    assert.equal((await call(router, 'GET', '/chat/cita/42', { pin })).statusCode, 200)
    assert.equal((await call(router, 'POST', '/chat/cita/42/mensajes', { pin, body: { content: 'Hola' } })).statusCode, 200)
    assert.deepEqual(service.calls.slice(-2), [
      ['getChatByAppointment', '42', { before: undefined, role }],
      ['sendReplyByAppointment', '42', { content: 'Hola', role }],
    ])
  }
})

test('la bandeja entrega búsqueda, filtro y rol calculado por el servidor', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerChatRoutes(router, service)
  const response = await call(router, 'GET', '/chat', {
    pin: 'pin-gerente',
    query: { page: '2', q: 'Elena sintética', filtro: 'sin-leer' },
  })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(service.calls[0], ['inbox', {
    page: '2',
    query: 'Elena sintética',
    filter: 'sin-leer',
    role: 'gerente',
    fresh: false,
  }])
  await call(router, 'GET', '/chat', { pin: 'pin-admin', query: { fresco: '1' } })
  assert.equal(service.calls.at(-1)[1].fresh, true, 'la consulta periódica pide la lista al día')
})

test('la bandeja admite SSE autenticado, publica eventos mínimos y limpia al cerrar la respuesta', async () => {
  const router = fakeRouter()
  const service = fakeService()
  const listeners = new Set()
  const eventBroker = {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    publish(event) { for (const listener of listeners) listener(event) },
  }
  registerChatRoutes(router, service, { eventBroker })
  const response = await call(router, 'GET', '/chat/eventos', { pin: 'pin-admin' })
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['Content-Type'], 'text/event-stream; charset=utf-8')
  eventBroker.publish({
    type: 'message_created',
    conversationId: 84,
    at: '2026-12-18T18:00:00.000Z',
    content: 'mensaje sintético no difundible',
  })
  assert.match(response.chunks.join(''), /"conversationId":84/)
  assert.doesNotMatch(response.chunks.join(''), /mensaje sintético/)
  response.close()
  assert.equal(listeners.size, 0)
})

test('el SSE del gerente solo transmite el ID de cita autorizado', async () => {
  const router = fakeRouter()
  const service = fakeService()
  service.managerAppointmentForConversation = async (conversationId) => {
    service.calls.push(['managerAppointmentForConversation', conversationId])
    return conversationId === 84 ? { citaId: 42 } : null
  }
  const listeners = new Set()
  const eventBroker = {
    configured: true,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  }
  registerChatRoutes(router, service, { eventBroker })
  const response = await call(router, 'GET', '/chat/eventos', { pin: 'pin-gerente' })
  for (const listener of listeners) {
    await listener({ type: 'message_created', conversationId: 84, at: '2026-12-18T18:00:00.000Z' })
    await listener({ type: 'message_created', conversationId: 99, at: '2026-12-18T18:00:00.000Z' })
  }
  const stream = response.chunks.join('')
  assert.match(stream, /"citaId":42/)
  assert.doesNotMatch(stream, /"conversationId":84/)
  assert.doesNotMatch(stream, /"conversationId":99/)
  assert.equal(service.calls.some(([name]) => name === 'managerAppointmentForConversation'), true)
  response.close()
  assert.equal(listeners.size, 0)
})

test('el SSE del gerente anuncia el cierre de la ventana de una cita elegible', async () => {
  const router = fakeRouter()
  const service = fakeService()
  service.inbox = async () => ({
    items: [{ citaId: 42, ventanaHasta: new Date(Date.now() - 1).toISOString() }],
    page: 1,
    hasMore: false,
  })
  registerChatRoutes(router, service, { eventBroker: { configured: true, subscribe: () => () => undefined } })
  const response = await call(router, 'GET', '/chat/eventos', { pin: 'pin-gerente' })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.match(response.chunks.join(''), /"tipo":"ventana_cerrada"/)
  assert.match(response.chunks.join(''), /"citaId":42/)
  response.close()
})

test('el resumen de avisos de citas no usa el teléfono en la ruta y es seguro para el gerente', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerChatRoutes(router, service)
  const response = await call(router, 'GET', '/chat/atencion/citas', { pin: 'pin-gerente' })
  assert.deepEqual(response.body, [])
  assert.equal(service.calls[0][0], 'appointmentAttentionSummary')
})

test('/chat/atencion no se confunde con un teléfono', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerChatRoutes(router, service)
  await call(router, 'GET', '/chat/atencion', { pin: 'pin-gerente' })
  assert.deepEqual(service.calls, [['attentionSummary']])
})

test('convierte los errores del chat en respuestas claras', async () => {
  const router = fakeRouter()
  const service = fakeService()
  service.sendReply = async () => { throw new ChatError('Ventana cerrada', 409, 'ventana_cerrada') }
  service.getChatByAppointment = async () => {
    throw new ChatError('Fuera de ventana', 403, 'fuera_de_ventana', {
      ventana: { desde: '2026-12-17T16:00:00Z', hasta: '2026-12-17T18:00:00Z' },
    })
  }
  service.getChat = async () => { throw new ChatwootError('timeout') }
  service.inbox = async () => { throw new ChatwootError('sin token', 503) }
  registerChatRoutes(router, service, { logger: { error() {} } })
  const closed = await call(router, 'POST', '/chat/%2B5214431313805/mensajes', { pin: 'pin-admin', body: { content: 'x' } })
  assert.deepEqual([closed.statusCode, closed.body.code], [409, 'ventana_cerrada'])
  const down = await call(router, 'GET', '/chat/%2B5214431313805', { pin: 'pin-admin' })
  assert.equal(down.statusCode, 502)
  assert.doesNotMatch(JSON.stringify(down.body), /timeout/)
  assert.equal((await call(router, 'GET', '/chat', { pin: 'pin-admin' })).statusCode, 503)
  const blocked = await call(router, 'GET', '/chat/cita/42', { pin: 'pin-gerente' })
  assert.deepEqual([blocked.statusCode, blocked.body.error_code, blocked.body.ventana.hasta], [
    403, 'fuera_de_ventana', '2026-12-17T18:00:00Z',
  ])
  assert.deepEqual(chatErrorResponse(new ChatMediaError('Archivo no permitido.')), {
    status: 400,
    body: { error: 'Archivo no permitido.', code: 'archivo_invalido' },
  })
})

test('el gerente envía archivos por ID de cita y descarga un adjunto sin ver su URL de origen', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerChatRoutes(router, service, { maxUploadBytes: 1024 })
  const boundary = 'limite-de-prueba'
  const body = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\nHola\r\n`
    + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="foto-sintetica.jpg"\r\n`
    + 'Content-Type: image/jpeg\r\n\r\nabc\r\n'
    + `--${boundary}--\r\n`,
  )
  const upload = await call(router, 'POST', '/chat/cita/42/archivos', {
    pin: 'pin-gerente',
    body,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  })
  assert.equal(upload.statusCode, 200)
  const uploadCall = service.calls.find(([name]) => name === 'sendAttachmentByAppointment')
  assert.equal(uploadCall[1], '42')
  assert.equal(uploadCall[2].role, 'gerente')
  assert.equal(uploadCall[2].content, 'Hola')
  assert.equal(uploadCall[2].file.fileName, 'foto-sintetica.jpg')
  assert.equal(JSON.stringify(uploadCall).includes('telefono'), false)

  const download = await call(router, 'GET', '/chat/cita/42/adjuntos/72/0', {
    pin: 'pin-gerente',
    headers: { range: 'bytes=0-1' },
  })
  assert.equal(download.statusCode, 206)
  assert.equal(download.headers['Content-Disposition'], 'attachment; filename="foto-sintetica.jpg"; filename*=UTF-8\'\'foto-sintetica.jpg')
  assert.equal(download.headers['content-range'], 'bytes 0-1/4')
  assert.equal(download.ended, true)
  assert.deepEqual(service.calls.at(-1), [
    'getChatAttachmentByAppointment', '42', '72', '0', { role: 'gerente', range: 'bytes=0-1' },
  ])
})

test('las rutas de archivos por teléfono son exclusivas de administración', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerChatRoutes(router, service)
  const boundary = 'limite-admin'
  const body = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="nota.pdf"\r\n`
    + 'Content-Type: application/pdf\r\n\r\nx\r\n'
    + `--${boundary}--\r\n`,
  )
  const manager = await call(router, 'POST', '/chat/%2B5214431313805/archivos', {
    pin: 'pin-gerente',
    body,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  })
  assert.equal(manager.statusCode, 403)
  assert.equal(service.calls.length, 0)

  const admin = await call(router, 'GET', '/chat/%2B5214431313805/adjuntos/72/0', {
    pin: 'pin-admin',
    headers: { range: 'bytes=0-1' },
  })
  assert.equal(admin.statusCode, 206)
  assert.equal(service.calls[0][0], 'getChatAttachment')
})
