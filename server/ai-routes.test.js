import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequirePin } from './auth.js'
import { registerAiRoutes } from './ai-routes.js'
import { ChatError } from './chat-service.js'

function fakeRouter() {
  const routes = []
  return {
    routes,
    post(path, ...handlers) { routes.push({ method: 'POST', path, handlers }) },
  }
}

function matchPath(pattern, path) {
  const names = []
  const regex = new RegExp(`^${pattern.replace(/:[^/]+/g, (name) => {
    names.push(name.slice(1))
    return '([^/]+)'
  })}$`)
  const match = regex.exec(path)
  return match ? Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1])])) : null
}

async function call(router, method, path, { pin, body = {} } = {}) {
  const route = router.routes.find((item) => item.method === method && matchPath(item.path, path))
  assert.ok(route, `ruta ${method} ${path} no registrada`)
  const req = {
    headers: { 'x-umbra-pin': pin },
    params: matchPath(route.path, path),
    body,
  }
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this },
  }
  const getPins = () => ({ adminPin: 'pin-admin', gerentePin: 'pin-gerente' })
  const chain = [createRequirePin(getPins), ...route.handlers]
  let index = 0
  const next = async () => {
    const handler = chain[index++]
    if (handler) await handler(req, res, next)
  }
  await next()
  return res
}

function fixture({ appointmentError } = {}) {
  const calls = []
  const chatService = {
    async getChatByAppointment(citaId, options) {
      calls.push(['getChatByAppointment', citaId, options])
      if (appointmentError) throw appointmentError
      return {
        citaId: Number(citaId),
        conversation: { id: 500 },
        cliente: { nombre: 'Nombre registrado sintético' },
        messages: [{ id: 1, author: 'cliente', text: 'Mensaje sintético' }],
      }
    },
    async getChat(telefono, options) {
      calls.push(['getChat', telefono, options])
      return { conversation: { id: 500 }, cliente: { nombre: 'Nombre admin sintético' }, messages: [] }
    },
    async sendAgentMessage() { calls.push(['sendAgentMessage']) },
  }
  const assistant = {
    async run(input) {
      calls.push(['assistant.run', input])
      return { resultado: 'Respuesta sugerida sintética', restantes: 99 }
    },
  }
  const router = fakeRouter()
  registerAiRoutes(router, { chatService, assistant, logger: { error() {} } })
  return { router, chatService, assistant, calls }
}

test('el gerente usa IA mediante el ID de cita y la respuesta no envía el mensaje', async () => {
  const { router, calls } = fixture()
  const response = await call(router, 'POST', '/chat/cita/42/ia', {
    pin: 'pin-gerente',
    body: { accion: 'sugerir', texto: '' },
  })

  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.body, { resultado: 'Respuesta sugerida sintética', restantes: 99 })
  assert.deepEqual(calls.map(([name]) => name), ['getChatByAppointment', 'assistant.run'])
  assert.deepEqual(calls[0], ['getChatByAppointment', '42', { role: 'gerente' }])
  assert.deepEqual(calls[1][1], {
    role: 'gerente',
    action: 'sugerir',
    tone: undefined,
    text: '',
    question: undefined,
    conversation: [{ id: 1, author: 'cliente', text: 'Mensaje sintético' }],
    sensitiveNames: ['Nombre registrado sintético'],
    conversationId: 500,
    citaId: 42,
  })
  assert.equal(calls.some(([name]) => name === 'sendAgentMessage'), false)
})

test('fuera de la ventana responde 403 antes de invocar IA', async () => {
  const { router, calls } = fixture({
    appointmentError: new ChatError(
      'El chat no está disponible dentro de la ventana.',
      403,
      'fuera_de_ventana',
      { ventana: { desde: '2026-12-17T15:00:00Z', hasta: '2026-12-17T17:00:00Z' } },
    ),
  })
  const response = await call(router, 'POST', '/chat/cita/42/ia', {
    pin: 'pin-gerente',
    body: { accion: 'sugerir' },
  })

  assert.equal(response.statusCode, 403)
  assert.equal(response.body.error_code, 'fuera_de_ventana')
  assert.deepEqual(calls.map(([name]) => name), ['getChatByAppointment'])
})

test('la ruta con teléfono solo está disponible para administración', async () => {
  const { router, calls } = fixture()
  const response = await call(router, 'POST', '/chat/%2B5214431313805/ia', {
    pin: 'pin-gerente',
    body: { accion: 'sugerir' },
  })

  assert.equal(response.statusCode, 403)
  assert.deepEqual(response.body, { error: 'Esta función solo está disponible para administración.' })
  assert.deepEqual(calls, [])
})

test('administración puede solicitar ayuda en su ruta existente de chat', async () => {
  const { router, calls } = fixture()
  const response = await call(router, 'POST', '/chat/%2B5214431313805/ia', {
    pin: 'pin-admin',
    body: { accion: 'preguntar', pregunta: 'Hazlo más breve' },
  })

  assert.equal(response.statusCode, 200)
  assert.deepEqual(calls.map(([name]) => name), ['getChat', 'assistant.run'])
  assert.deepEqual(calls[0], ['getChat', '+5214431313805', { role: 'admin' }])
  assert.equal(calls.some(([name]) => name === 'sendAgentMessage'), false)
})
