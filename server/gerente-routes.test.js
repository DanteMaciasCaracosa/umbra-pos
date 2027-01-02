import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { ADMIN_ROUTE_POLICIES, isAdminRouteAllowed } from './auth.js'
import { createAdminRouteGuard } from './gerente-access.js'

const directory = path.dirname(fileURLToPath(import.meta.url))
const routeSources = ['index.js', 'chat-routes.js', 'ai-routes.js', 'bot-fallos-routes.js', 'caja.js', 'equipo.js', 'inventario.js', 'agenda.js']

async function declaredRoutes() {
  const declarations = []
  for (const filename of routeSources) {
    const source = await readFile(path.join(directory, filename), 'utf8')
    const pattern = /\brouter\.(get|post|put|patch|delete)\(\s*(['"])([^'"]+)\2/g
    for (const match of source.matchAll(pattern)) {
      declarations.push({ method: match[1].toUpperCase(), path: match[3] })
    }
  }
  return declarations
}

function concretePath(pattern) {
  return pattern.replace(/:([A-Za-z0-9_]+)/g, '12345')
}

function fakeResponse() {
  const headers = {}
  return {
    statusCode: 200,
    body: null,
    headers,
    status(code) { this.statusCode = code; return this },
    set(name, value) {
      if (typeof name === 'object') Object.assign(headers, name)
      else headers[name] = value
      return this
    },
    setHeader(name, value) { headers[name] = value; return this },
    json(body) { this.body = body; return this },
  }
}

function invoke(guard, method, route, role = 'gerente') {
  const res = fakeResponse()
  let nextCalled = false
  guard({ adminRol: role, method, path: route }, res, () => { nextCalled = true })
  return { res, nextCalled }
}

test('cada ruta registrada en /api/admin está clasificada en la tabla de permisos', async () => {
  const declared = await declaredRoutes()
  const policies = new Set(ADMIN_ROUTE_POLICIES.map(({ method, path: route }) => `${method} ${route}`))
  const actual = new Set(declared.map(({ method, path: route }) => `${method} ${route}`))
  assert.deepEqual([...actual].sort(), [...policies].sort())
})

test('el guard recorre cada ruta declarada y comprueba acceso total de admin y lista blanca gerente', async () => {
  const guard = createAdminRouteGuard({ logger: { warn() {} } })
  const declared = await declaredRoutes()
  for (const { method, path: pattern } of declared) {
    const route = concretePath(pattern)
    const allowed = isAdminRouteAllowed('gerente', method, route)
    const { res, nextCalled } = invoke(guard, method, route)
    assert.equal(nextCalled, allowed, `${method} ${pattern}: acceso gerente`)
    if (!allowed) assert.equal(res.statusCode, 403, `${method} ${pattern}: debe devolver 403`)
    const adminResult = invoke(guard, method, route, 'admin')
    assert.equal(adminResult.nextCalled, true, `${method} ${pattern}: acceso admin`)
  }
})

test('el recorrido HTTP monta y sanea todas las rutas del gerente con datos ficticios', async () => {
  const syntheticDigits = '1'.repeat(10)
  const registeredName = 'Nombre registrado de prueba'
  const whatsappName = 'Perfil alternativo de prueba'
  const originalFetch = globalThis.fetch
  const originalDateNow = Date.now
  const envKeys = [
    'NODE_ENV', 'PGHOST', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'CLIENTES_DATABASE',
    'ADMIN_PIN', 'GERENTE_PIN', 'GERENTE_HORA_ABRE', 'GERENTE_HORA_CIERRA',
    'CHATWOOT_API_TOKEN', 'CHATWOOT_BASE_URL', 'CHATWOOT_ACCOUNT_ID', 'CHATWOOT_INBOX_ID',
    'CHAT_SEND_ALLOWLIST', 'CHATWOOT_WEBHOOK_SECRET', 'OPENAI_API_KEY', 'OPENAI_MODEL',
    'OPENAI_BASE_URL', 'AI_DAILY_LIMIT_PER_ROLE', 'AI_TIMEOUT_MS',
  ]
  const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]))
  const logs = []
  const outboundRequests = []
  const databaseQueries = []
  let server
  let pool
  let clientesPool
  const originalConsole = {
    error: console.error,
    warn: console.warn,
    log: console.log,
  }

  const mexicoDateKey = (instant) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instant)
    const get = (type) => parts.find((part) => part.type === type)?.value || ''
    return `${get('year')}-${get('month')}-${get('day')}`
  }
  const mexicoNoon = (dateKey) => {
    const [year, month, day] = dateKey.split('-').map(Number)
    const target = Date.UTC(year, month - 1, day, 12)
    let candidate = target
    for (let attempt = 0; attempt < 3; attempt++) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Mexico_City',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(candidate)
      const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0)
      const represented = Date.UTC(
        get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'),
      )
      candidate += target - represented
    }
    return candidate
  }

  try {
    const today = mexicoDateKey(new Date())
    const fixedNow = mexicoNoon(today)
    const appointmentStart = new Date(fixedNow + 15 * 60_000).toISOString()
    const appointmentEnd = new Date(fixedNow + 35 * 60_000).toISOString()
    const visitTicket = {
      id: 'ticket-sintetico',
      clientPhone: syntheticDigits,
      clientName: registeredName,
      notes: `Nota sintética ${syntheticDigits}`,
    }
    const seedVisit = {
      appointment_id: '12345',
      ticket_id: visitTicket.id,
      registered_by: 'gerente',
      created_at: new Date(fixedNow).toISOString(),
      ticket_data: visitTicket,
    }
    const seedAppointment = {
      id: 12345,
      cliente_telefono: syntheticDigits,
      inicio: appointmentStart,
      fin: appointmentEnd,
      status_cita: 'pendiente',
      fecha_creacion: new Date(fixedNow).toISOString(),
      source: 'prueba',
      cliente_nombre: registeredName,
      cliente_estado: 'activo',
      nombre_perfil_whatsapp: whatsappName,
    }
    const seedState = {
      [today]: {
        date: today,
        tickets: [visitTicket],
        expenses: [],
        isClosed: false,
      },
    }
    const waitlistToday = mexicoDateKey(new Date())
    const seedWaitlist = {
      id: 1,
      cliente_telefono: syntheticDigits,
      requested_date: waitlistToday,
      status: 'waiting',
      stored_status: 'waiting',
      offered_times: [],
      nombre: registeredName,
      agendo: false,
    }

    process.env.NODE_ENV = 'test'
    process.env.PGHOST = '127.0.0.1'
    process.env.PGUSER = 'prueba'
    process.env.PGPASSWORD = 'valor-sintetico-de-prueba'
    process.env.PGDATABASE = 'prueba_pos'
    process.env.CLIENTES_DATABASE = 'prueba_clientes'
    process.env.ADMIN_PIN = 'pin-admin-de-prueba'
    process.env.GERENTE_PIN = 'pin-gerente-de-prueba'
    process.env.GERENTE_HORA_ABRE = '09:00'
    process.env.GERENTE_HORA_CIERRA = '19:00'
    process.env.CHATWOOT_API_TOKEN = 'token-sintetico-de-prueba'
    process.env.CHATWOOT_BASE_URL = 'http://chatwoot-test.invalid'
    process.env.CHATWOOT_ACCOUNT_ID = '1'
    process.env.CHATWOOT_INBOX_ID = ''
    process.env.CHAT_SEND_ALLOWLIST = ''
    process.env.CHATWOOT_WEBHOOK_SECRET = ''
    process.env.OPENAI_API_KEY = ''
    process.env.OPENAI_MODEL = ''
    process.env.OPENAI_BASE_URL = 'https://api.openai.com/v1'
    process.env.AI_DAILY_LIMIT_PER_ROLE = '100'
    process.env.AI_TIMEOUT_MS = '20000'
    Date.now = () => fixedNow

    const realFetch = originalFetch
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      const method = init?.method || 'GET'
      outboundRequests.push({ input: url.href, method, body: init?.body })
      let payload = {}
      if (url.pathname.endsWith('/contacts/search')) {
        payload = { payload: [{ id: 8765, phone_number: syntheticDigits, name: whatsappName }] }
      } else if (url.pathname.endsWith('/contacts/8765/conversations')) {
        payload = {
          payload: [{
            id: 5678,
            channel: 'Channel::Whatsapp',
            last_activity_at: fixedNow / 1000,
            meta: { channel: 'Channel::Whatsapp', sender: { phone_number: syntheticDigits, name: whatsappName } },
          }],
        }
      } else if (url.pathname.endsWith('/conversations/5678/messages') && method === 'POST') {
        const requestBody = JSON.parse(String(init?.body || '{}'))
        payload = {
          id: 22,
          content: requestBody.content,
          message_type: 'outgoing',
          created_at: fixedNow / 1000,
          sender: { type: 'user', name: 'Equipo POS de prueba' },
        }
      } else if (url.pathname.endsWith('/conversations/5678/messages')) {
        payload = {
          payload: [{
            id: 11,
            content: `Llego 5 minutos tarde ${syntheticDigits}`,
            message_type: 'incoming',
            created_at: fixedNow / 1000,
            sender: { type: 'contact', name: whatsappName, phone_number: syntheticDigits },
          }],
        }
      } else if (url.pathname.endsWith('/conversations/5678')) {
        payload = {
          id: 5678,
          status: 'open',
          can_reply: true,
          last_activity_at: fixedNow / 1000,
        }
      }
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const { app, router, pool: posPool, clientesPool: customerPool } = await import('./index.js')
    pool = posPool
    clientesPool = customerPool

    const resultForQuery = (database, sql, params = []) => {
      databaseQueries.push({ database, sql: String(sql), params })
      const statement = String(sql).replace(/\s+/g, ' ').trim()
      if (database === 'pos') {
        if (statement.includes('SELECT data, reset_epoch FROM pos_state')) {
          return { rows: [{ data: seedState, reset_epoch: 0 }], rowCount: 1 }
        }
        if (statement.includes('SELECT data FROM pos_state')) {
          return { rows: [{ data: seedState }], rowCount: 1 }
        }
        if (statement.includes('SELECT reset_epoch FROM pos_state')) {
          return { rows: [{ reset_epoch: 0 }], rowCount: 1 }
        }
        if (statement.includes('INSERT INTO pos_chat_replies')) {
          return { rows: [{ id: 42 }], rowCount: 1 }
        }
        if (statement.includes('FROM pos_visits') && statement.includes('ticket_data')) {
          return { rows: [seedVisit], rowCount: 1 }
        }
        if (statement.includes('FROM pos_visits') && statement.includes('ticket_id')) {
          return { rows: [seedVisit], rowCount: 1 }
        }
        return { rows: [], rowCount: 0 }
      }

      if (statement.includes('SELECT COUNT(*)::int AS total') && statement.includes('FROM citas c')) {
        return { rows: [{ total: 1 }], rowCount: 1 }
      }
      if (statement.includes('SELECT c.id, c.cliente_telefono') && statement.includes('FROM citas c')) {
        return { rows: [seedAppointment], rowCount: 1 }
      }
      if (statement.includes('SELECT c.id::text AS id, c.cliente_telefono') && statement.includes('FROM citas c')) {
        return { rows: [seedAppointment], rowCount: 1 }
      }
      if (statement.includes('SELECT c.*, u.nombre AS cliente_nombre')) {
        return { rows: [seedAppointment], rowCount: 1 }
      }
      if (statement.includes('SELECT c.id::text AS id, c.cliente_telefono')) {
        return { rows: [seedAppointment], rowCount: 1 }
      }
      if (statement.includes('SELECT id::text AS id, inicio, status_cita')) {
        return {
          rows: [{
            id: String(seedAppointment.id),
            inicio: seedAppointment.inicio,
            status_cita: seedAppointment.status_cita,
          }],
          rowCount: 1,
        }
      }
      if (statement.includes('SELECT inicio, status_cita FROM citas')) {
        return { rows: [{ inicio: appointmentStart, status_cita: 'finalizada' }], rowCount: 1 }
      }
      if (statement.includes('FROM waitlist w')) return { rows: [seedWaitlist], rowCount: 1 }
      if (statement.includes('SELECT telefono, nombre, nombre_perfil_whatsapp, id_chatwoot')) {
        return {
          rows: [{
            telefono: syntheticDigits,
            nombre: registeredName,
            nombre_perfil_whatsapp: whatsappName,
            id_chatwoot: '',
          }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    }

    const patchPool = (target, database) => {
      target.query = (sql, params) => Promise.resolve(resultForQuery(database, sql, params))
      target.connect = async () => ({
        query: (sql, params) => Promise.resolve(resultForQuery(database, sql, params)),
        release() {},
      })
    }
    patchPool(pool, 'pos')
    patchPool(clientesPool, 'clientes')

    console.error = (...args) => logs.push(args)
    console.warn = (...args) => logs.push(args)
    console.log = (...args) => logs.push(args)

    const declared = await declaredRoutes()
    const mounted = router.stack.flatMap((layer) => {
      if (!layer.route) return []
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]
      return paths.flatMap((route) => Object.entries(layer.route.methods)
        .filter(([, enabled]) => enabled)
        .map(([method]) => ({ method: method.toUpperCase(), path: route })))
    })
    const routeKey = ({ method, path: route }) => `${method} ${route}`
    assert.deepEqual(
      mounted.map(routeKey).sort(),
      declared.map(routeKey).sort(),
      'router.stack debe incluir exactamente las rutas declaradas bajo /api/admin',
    )

    server = app.listen(0)
    await new Promise((resolve, reject) => {
      server.once('listening', resolve)
      server.once('error', reject)
    })
    const address = server.address()
    const base = `http://127.0.0.1:${address.port}`
    const todayKey = mexicoDateKey(new Date(fixedNow))
    const loginResponse = await realFetch(`${base}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: 'pin-gerente-de-prueba' }),
    })
    const loginBody = await loginResponse.json()
    assert.equal(loginResponse.status, 200)
    assert.equal(loginBody.role, 'gerente')

    const call = async (method, pathname, body, role = 'gerente') => {
      const response = await realFetch(`${base}${pathname}`, {
        method,
        headers: {
          'x-umbra-pin': role === 'admin' ? 'pin-admin-de-prueba' : 'pin-gerente-de-prueba',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      let text = ''
      if (pathname.endsWith('/chat/eventos')) {
        await response.body?.cancel()
      } else {
        text = await response.text()
      }
      let responseBody
      try {
        responseBody = JSON.parse(text)
      } catch {
        responseBody = text
      }
      const headers = Object.fromEntries(response.headers.entries())
      const serialized = JSON.stringify({ body: responseBody, headers }).replace(/[+\s().-]/g, '')
      if (role === 'gerente') {
        assert.equal(/\d{10,}/.test(serialized), false, `${method} ${pathname}: respuesta o encabezado con dato sensible`)
      }
      return { status: response.status, body: responseBody, headers }
    }

    const stackRoutes = mounted.map(({ method, path: pattern }) => ({ method, path: pattern }))
    for (const { method, path: pattern } of stackRoutes) {
      const variants = pattern.includes(':') ? [false, true] : [false]
      for (const invalid of variants) {
        const route = pattern.replace(/:([A-Za-z0-9_]+)/g, (_match, parameter) => {
          if (parameter === 'telefono') return invalid ? 'dato-invalido' : syntheticDigits
          if (parameter === 'ticketId') return invalid ? syntheticDigits : 'ticket-sintetico'
          return invalid ? 'no-es-id' : '12345'
        })
        const query = method === 'GET' && pattern === '/citas'
          ? `?fecha=${todayKey}&nombre=${encodeURIComponent(registeredName)}`
          : ''
        const body = method === 'GET' ? undefined : (
          pattern === '/chat/cita/:citaId/mensajes'
            ? { content: `Respuesta sintética ${syntheticDigits}` }
            : {}
        )
        const beforeQueries = databaseQueries.length
        const response = await call(method, `/api/admin${route}${query}`, body)
        const allowed = !invalid && isAdminRouteAllowed('gerente', method, route)
        if (!invalid && pattern === '/chat/cita/:citaId/mensajes') {
          assert.equal(response.status, 200, 'la respuesta de chat de prueba debe quedarse dentro del transporte simulado')
        }
        if (!allowed) {
          assert.equal(response.status, 403, `${method} ${pattern}: ruta o parámetro no permitido`)
          assert.equal(databaseQueries.length, beforeQueries, `${method} ${pattern}: una ruta bloqueada no debe consultar datos`)
        }
      }
    }

    const stateResponse = await call('GET', '/api/state')
    assert.equal(stateResponse.status, 200)
    assert.equal(JSON.stringify(stateResponse.body).includes('clientPhone'), false)
    assert.equal(JSON.stringify(stateResponse.body).includes(whatsappName), false)
    assert.equal(JSON.stringify(stateResponse.body).includes(registeredName), false)
    assert.match(JSON.stringify(stateResponse.body), /número oculto/)

    const citasResponse = await call('GET', `/api/admin/citas?fecha=${todayKey}`)
    assert.equal(citasResponse.status, 200)
    assert.match(JSON.stringify(citasResponse.body), new RegExp(registeredName))
    assert.equal(JSON.stringify(citasResponse.body).includes(whatsappName), false)
    assert.equal(JSON.stringify(citasResponse.body).includes('cliente_telefono'), false)

    const detailResponse = await call('GET', '/api/admin/citas/12345')
    assert.equal(detailResponse.status, 200)
    assert.deepEqual(detailResponse.body.historial, [{
      inicio: appointmentStart,
      status_cita: 'finalizada',
    }])
    assert.equal(JSON.stringify(detailResponse.body).includes(whatsappName), false)

    const chatResponse = await call('GET', '/api/admin/chat/cita/12345')
    assert.equal(chatResponse.status, 200)
    assert.deepEqual(chatResponse.body.cliente, { nombre: registeredName })
    assert.equal(JSON.stringify(chatResponse.body).includes(whatsappName), false)
    assert.equal(chatResponse.body.messages[0].authorName, 'Cliente')
    assert.equal(chatResponse.body.messages[0].text, 'Llego 5 minutos tarde [número oculto]')

    const attentionResponse = await call('GET', '/api/admin/chat/atencion/citas')
    assert.equal(attentionResponse.status, 200)
    assert.equal(attentionResponse.body[0].citaId, 12345)
    assert.equal(attentionResponse.body[0].reason, 'aviso')
    assert.equal(JSON.stringify(attentionResponse.body).includes(syntheticDigits), false)
    assert.equal(JSON.stringify(attentionResponse.body).includes(whatsappName), false)

    const waitlistResponse = await call('GET', '/api/admin/waitlist')
    assert.equal(waitlistResponse.status, 200)
    assert.equal(JSON.stringify(waitlistResponse.body).includes('telefono'), false)
    assert.equal(JSON.stringify(waitlistResponse.body).includes(registeredName), false)
    const adminWaitlistResponse = await call('GET', '/api/admin/waitlist', undefined, 'admin')
    assert.equal(adminWaitlistResponse.status, 200)
    assert.match(JSON.stringify(adminWaitlistResponse.body), new RegExp(registeredName))
    assert.match(JSON.stringify(adminWaitlistResponse.body), new RegExp(syntheticDigits))

    const beforePhoneSearch = databaseQueries.length
    const phoneSearch = await call(
      'GET',
      `/api/admin/citas?nombre=${encodeURIComponent(syntheticDigits)}`,
    )
    assert.equal(phoneSearch.status, 200)
    assert.deepEqual(phoneSearch.body.data, [])
    assert.equal(databaseQueries.length, beforePhoneSearch, 'buscar por teléfono no debe consultar la base')

    assert.ok(outboundRequests.length > 0, 'el chat debe recorrer el adaptador HTTP simulado')
    assert.equal(outboundRequests.every((request) => (
      new URL(request.input).hostname === 'chatwoot-test.invalid'
    )), true, 'ninguna llamada de prueba debe salir hacia servicios reales')
    const sentChatMessages = outboundRequests.filter((request) => (
      request.method === 'POST' && request.input.endsWith('/conversations/5678/messages')
    ))
    assert.equal(sentChatMessages.length, 1)
    assert.equal(JSON.parse(String(sentChatMessages[0].body)).content,
      'Respuesta sintética [número oculto]')
    assert.equal(logs.some((args) => {
      const compact = JSON.stringify(args).replace(/[+\s().-]/g, '')
      return /\d{10,}/.test(compact)
    }), false, 'los logs no deben incluir números de teléfono')
  } finally {
    if (server?.listening) {
      await new Promise((resolve) => server.close(resolve))
    }
    await Promise.all([pool?.end?.(), clientesPool?.end?.()])
    globalThis.fetch = originalFetch
    Date.now = originalDateNow
    console.error = originalConsole.error
    console.warn = originalConsole.warn
    console.log = originalConsole.log
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test('una ruta nueva o con parámetros basura no evade el cierre por omisión', () => {
  const guard = createAdminRouteGuard({ logger: { warn() {} } })
  for (const [method, route] of [
    ['GET', '/ruta-nueva'],
    ['GET', '/clientes/442 123 4567'],
    ['POST', '/chat/4421234567/mensajes'],
    ['GET', '/citas/abc'],
  ]) {
    const { res, nextCalled } = invoke(guard, method, route)
    assert.equal(nextCalled, false)
    assert.equal(res.statusCode, 403)
  }
})
