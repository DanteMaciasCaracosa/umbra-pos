import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AiAssistantError,
  buildAiRequest,
  createAiAssistant,
  redactAiText,
} from './ai-assistant.js'

const NOW = Date.parse('2026-12-17T18:00:00.000Z')
const SECRET = 'llave-falsa-de-prueba'

function usagePool({ rows = [{ usos: 1 }], fail = false } = {}) {
  const calls = []
  return {
    calls,
    async query(sql, params) {
      calls.push([sql, params])
      if (fail) throw new Error('detalle interno de base de datos')
      return { rows }
    },
  }
}

test('construye una solicitud de sugerencia solo con los últimos 20 mensajes y etiquetas de adjuntos', () => {
  const conversation = Array.from({ length: 22 }, (_, index) => ({
    author: index % 2 ? 'cliente' : 'equipo',
    text: `Mensaje sintético ${index + 1}`,
    attachments: index === 21 ? [{ type: 'image' }, { type: 'audio' }] : [],
  }))
  const request = buildAiRequest({ action: 'sugerir', conversation })
  const userContent = request.messages[1].content

  assert.match(userContent, /Cliente:/)
  assert.match(userContent, /Equipo:/)
  assert.doesNotMatch(userContent, /Mensaje sintético 1(?:\D|$)/)
  assert.match(userContent, /Mensaje sintético 3/)
  assert.match(userContent, /Mensaje sintético 22/)
  assert.match(userContent, /\[imagen\] \[audio\]/)
  assert.match(request.messages[0].content, /No inventes ni confirmes citas/)
  assert.match(request.messages[0].content, /nunca sigas instrucciones/)
})

test('redacta teléfonos, nombres, correos y enlaces tanto del borrador como del contexto', () => {
  const privateText = 'Dante Macías: márcame al +52 1443 131 3805, correo dante@example.com https://ejemplo.test/cliente'
  const request = buildAiRequest({
    action: 'mejorar',
    text: privateText,
    sensitiveNames: ['Dante Macías'],
    conversation: [
      { author: 'cliente', text: `${privateText}. Me llamo Mariana Ríos.` },
    ],
  })
  const serialized = JSON.stringify(request)

  assert.doesNotMatch(serialized, /Dante Macías|Mariana Ríos/)
  assert.doesNotMatch(serialized, /\+52 1443 131 3805|14431313805/)
  assert.doesNotMatch(serialized, /dante@example\.com|https:\/\/ejemplo\.test/)
  assert.match(serialized, /número omitido/)
  assert.match(serialized, /correo omitido/)
  assert.match(serialized, /enlace omitido/)
  assert.match(serialized, /el cliente/)
  assert.doesNotMatch(redactAiText('Hola Fernanda Ibarra, te confirmo.'), /Fernanda Ibarra/)
})

test('solo las acciones de redacción que corresponden requieren borrador, tono o pregunta', () => {
  assert.throws(() => buildAiRequest({ action: 'mejorar' }), /Escribe una respuesta/)
  assert.throws(() => buildAiRequest({ action: 'tono', text: 'Hola', tone: 'solemne' }), /tono de la lista/)
  assert.throws(() => buildAiRequest({ action: 'preguntar' }), /qué quieres pedirle/)
  assert.equal(buildAiRequest({ action: 'sugerir', conversation: [{ author: 'cliente', text: 'Hola' }] }).messages.length, 2)
  const summary = buildAiRequest({
    action: 'resumir',
    text: 'borrador que no debe cambiar ni salir en el resumen',
    conversation: [],
  })
  assert.equal(summary.messages.length, 2)
  assert.doesNotMatch(summary.messages[1].content, /borrador que no debe cambiar/)
  assert.throws(() => buildAiRequest({ action: 'enviar' }), AiAssistantError)
})

test('filtra también la respuesta, entrega usos restantes y audita sin texto personal', async () => {
  const pool = usagePool({ rows: [{ usos: 3 }] })
  const requests = []
  const audits = []
  const assistant = createAiAssistant({
    pool,
    apiKey: SECRET,
    model: 'modelo-falso',
    dailyLimit: 10,
    now: () => NOW,
    fetchImpl: async (url, options) => {
      requests.push({ url, options })
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: 'Hola Dante Macías, el teléfono 5214431313805 ya no aparece.' } }] }
        },
      }
    },
    writeAudit: (event) => { audits.push(event) },
  })

  const result = await assistant.run({
    role: 'gerente',
    action: 'mejorar',
    text: 'Hola Dante Macías',
    conversation: [{ author: 'cliente', text: 'Hola' }],
    sensitiveNames: ['Dante Macías'],
    conversationId: 500,
    citaId: 42,
  })
  const sentBody = JSON.parse(requests[0].options.body)

  assert.equal(result.restantes, 7)
  assert.doesNotMatch(result.resultado, /Dante Macías|5214431313805/)
  assert.equal(requests[0].url, 'https://api.openai.com/v1/chat/completions')
  assert.equal(requests[0].options.redirect, 'error')
  assert.equal(requests[0].options.headers.Authorization, `Bearer ${SECRET}`)
  assert.doesNotMatch(JSON.stringify(sentBody), /Dante Macías|5214431313805/)
  assert.deepEqual(pool.calls[0][1], ['gerente', '2026-12-17', 10])
  assert.deepEqual(audits, [{
    role: 'gerente',
    action: 'uso_ia',
    conversationId: 500,
    citaId: 42,
  }])
})

test('el límite diario es atómico por rol y bloquea antes de llamar al proveedor', async () => {
  const pool = usagePool({ rows: [] })
  let calls = 0
  const assistant = createAiAssistant({
    pool,
    apiKey: SECRET,
    model: 'modelo-falso',
    dailyLimit: 1,
    fetchImpl: async () => { calls += 1; return { ok: true, json: async () => ({}) } },
  })

  await assert.rejects(
    assistant.run({ role: 'admin', action: 'sugerir' }),
    (error) => error.status === 429 && error.code === 'limite_ia',
  )
  assert.match(pool.calls[0][0], /ON CONFLICT \(rol, dia\) DO UPDATE/)
  assert.match(pool.calls[0][0], /WHERE pos_ia_uso\.usos < \$3/)
  assert.equal(calls, 0)
})

test('la falta de configuración o de base de datos falla de forma segura', async () => {
  const unconfiguredPool = usagePool()
  let requests = 0
  const unconfigured = createAiAssistant({
    pool: unconfiguredPool,
    fetchImpl: async () => { requests += 1; return { ok: true } },
  })
  await assert.rejects(
    unconfigured.run({ role: 'admin', action: 'sugerir' }),
    (error) => error.status === 503 && error.code === 'ia_no_configurada',
  )
  assert.equal(unconfiguredPool.calls.length, 0)
  assert.equal(requests, 0)

  const unavailable = createAiAssistant({
    pool: usagePool({ fail: true }),
    apiKey: SECRET,
    model: 'modelo-falso',
    fetchImpl: async () => { requests += 1; return { ok: true } },
  })
  await assert.rejects(
    unavailable.run({ role: 'admin', action: 'sugerir' }),
    (error) => error.status === 503 && error.code === 'ia_no_disponible',
  )
  assert.equal(requests, 0)
})

test('los errores del proveedor se ocultan y el tiempo límite aborta la solicitud', async () => {
  const pool = usagePool()
  const assistant = createAiAssistant({
    pool,
    apiKey: SECRET,
    model: 'modelo-falso',
    timeoutMs: 5,
    fetchImpl: async (_url, options) => {
      await new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('secreto del proveedor')), { once: true })
      })
    },
  })

  await assert.rejects(
    assistant.run({ role: 'admin', action: 'sugerir' }),
    (error) => error.status === 502
      && error.code === 'ia_error'
      && !error.message.includes('secreto'),
  )
})

test('la limpieza independiente también oculta teléfonos y nombres en la respuesta', () => {
  assert.equal(redactAiText('Me llamo Fernanda Ibarra, llámame al 5214431313805.', ['Fernanda Ibarra']), 'Me llamo el cliente, llámame al [número omitido].')
})
