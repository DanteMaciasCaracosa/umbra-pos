import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequirePin } from './auth.js'
import { BotFallosError } from './bot-fallos.js'
import { registerBotFallosRoutes } from './bot-fallos-routes.js'

function fakeRouter() {
  const routes = []
  const add = (method) => (path, ...handlers) => routes.push({ method, path, handlers })
  return { routes, get: add('GET'), post: add('POST') }
}

function matchPath(pattern, path) {
  const names = []
  const regex = new RegExp(`^${pattern.replace(/:[^/]+/g, (name) => { names.push(name.slice(1)); return '([^/]+)' })}$`)
  const match = regex.exec(path)
  if (!match) return null
  return Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1])]))
}

const requirePin = createRequirePin(() => ({ adminPin: 'pin-admin', gerentePin: 'pin-gerente' }))

async function call(router, method, path, { pin, body, query = {} } = {}) {
  // Igual que Express: gana la primera ruta registrada que coincide.
  const route = router.routes.find((candidate) => candidate.method === method && matchPath(candidate.path, path))
  assert.ok(route, `ruta ${method} ${path} no registrada`)
  const req = { headers: pin ? { 'x-umbra-pin': pin } : {}, params: matchPath(route.path, path), body, query }
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
  }
  const chain = [requirePin, ...route.handlers]
  let index = 0
  const next = async () => {
    const handler = chain[index++]
    if (handler) await handler(req, res, next)
  }
  await next()
  return res
}

function fakeService() {
  const calls = []
  const record = (name) => async (...args) => { calls.push([name, ...args]); return { ok: true } }
  return {
    calls,
    summary: record('summary'),
    list: record('list'),
    detail: record('detail'),
    descartar: record('descartar'),
    resolverAMano: record('resolverAMano'),
    corregir: record('corregir'),
  }
}

const ALL_ROUTES = [
  ['GET', '/bot-fallos/resumen'],
  ['GET', '/bot-fallos'],
  ['GET', '/bot-fallos/7'],
  ['POST', '/bot-fallos/7/descartar'],
  ['POST', '/bot-fallos/7/resuelto-a-mano'],
  ['POST', '/bot-fallos/7/corregir'],
]

test('sin PIN válido ninguna ruta responde', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerBotFallosRoutes(router, service)
  for (const [method, path] of ALL_ROUTES) {
    assert.equal((await call(router, method, path)).statusCode, 401, `${method} ${path}`)
    assert.equal((await call(router, method, path, { pin: 'incorrecto' })).statusCode, 401)
  }
  assert.equal(service.calls.length, 0)
})

test('el gerente recibe 403 en todas las rutas y el servicio nunca se llama', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerBotFallosRoutes(router, service)
  for (const [method, path] of ALL_ROUTES) {
    const response = await call(router, method, path, { pin: 'pin-gerente', body: { confirmar: true } })
    assert.equal(response.statusCode, 403, `${method} ${path}`)
    assert.match(response.body.error, /no tiene permiso/)
  }
  assert.equal(service.calls.length, 0)
})

test('el administrador usa todas las rutas y el rol sale del PIN, no del cuerpo', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerBotFallosRoutes(router, service)
  for (const [method, path] of ALL_ROUTES) {
    assert.equal((await call(router, method, path, { pin: 'pin-admin', body: { confirmar: true, nota: 'ok', role: 'gerente' }, query: { estado: 'nuevo' } })).statusCode, 200)
  }
  assert.deepEqual(service.calls, [
    ['summary'],
    ['list', { estado: 'nuevo' }],
    ['detail', '7'],
    ['descartar', '7', { nota: 'ok', role: 'admin' }],
    ['resolverAMano', '7', { nota: 'ok', role: 'admin' }],
    ['corregir', '7', { confirmar: true, role: 'admin' }],
  ])
})

test('/bot-fallos/resumen no se confunde con un id', async () => {
  const router = fakeRouter()
  const service = fakeService()
  registerBotFallosRoutes(router, service)
  await call(router, 'GET', '/bot-fallos/resumen', { pin: 'pin-admin' })
  assert.deepEqual(service.calls, [['summary']])
})

test('convierte los errores en respuestas claras sin filtrar datos internos', async () => {
  const router = fakeRouter()
  const service = fakeService()
  const logs = []
  service.corregir = async () => { throw new BotFallosError('Este caso ya fue enviado a corrección.', 409, 'estado_no_permitido') }
  service.detail = async () => { throw Object.assign(new Error('fila con +5214431313805 y Hola'), { code: '57014' }) }
  registerBotFallosRoutes(router, service, { logger: { error: (...args) => logs.push(args) } })
  const conflicto = await call(router, 'POST', '/bot-fallos/7/corregir', { pin: 'pin-admin', body: { confirmar: true } })
  assert.deepEqual([conflicto.statusCode, conflicto.body.code], [409, 'estado_no_permitido'])
  const caido = await call(router, 'GET', '/bot-fallos/7', { pin: 'pin-admin' })
  assert.equal(caido.statusCode, 500)
  assert.doesNotMatch(JSON.stringify(caido.body), /5214431313805|Hola/)
  assert.doesNotMatch(JSON.stringify(logs), /5214431313805|Hola/)
  assert.match(JSON.stringify(logs), /57014/)
})
