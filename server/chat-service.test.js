import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatError, createChatService, parseAllowlist } from './chat-service.js'
import { createChatwootClient } from './chatwoot-client.js'

const T0 = Date.parse('2026-12-14T16:00:00.000Z')
const sec = (minutes) => Math.floor((T0 + minutes * 60 * 1000) / 1000)
const TEST_PHONE = '+5214431313805'

const customer = (id, content, minutes) => ({
  id, content, message_type: 0, created_at: sec(minutes), private: false,
  sender: { id: 77, name: 'Dante', type: 'contact', phone_number: TEST_PHONE },
})
const bot = (id, content, minutes) => ({
  id, content, message_type: 1, created_at: sec(minutes), private: false,
  content_attributes: { umbra_bot: true }, sender: { id: 1, name: 'UMBRA Bot', type: 'agent_bot' },
})
const agent = (id, content, minutes) => ({
  id, content, message_type: 1, created_at: sec(minutes), private: false,
  content_attributes: {}, sender: { id: 9, name: 'Equipo POS', type: 'user' },
})

function fakeChatwoot({ messages = [], canReply = true, sender = { id: 9, name: 'Equipo POS', type: 'user' } } = {}) {
  const calls = []
  const conversation = {
    id: 500, inbox_id: 14, can_reply: canReply, status: 'open', last_activity_at: sec(1),
    meta: { channel: 'Channel::Whatsapp', sender: { name: 'Dante', phone_number: TEST_PHONE } },
    messages: messages.slice(-1), unread_count: 2,
  }
  return {
    calls,
    conversation,
    async getContact(id) { calls.push(['getContact', id]); return { id: 77, name: 'Dante', phone_number: TEST_PHONE } },
    async searchContacts(q) { calls.push(['searchContacts', q]); return [{ id: 77, name: 'Dante', phone_number: TEST_PHONE }] },
    async contactConversations(id) {
      calls.push(['contactConversations', id])
      return [{ ...conversation }, { id: 400, inbox_id: 3, last_activity_at: sec(10), meta: { channel: 'Channel::Email' } }]
    },
    async getConversation(id) { calls.push(['getConversation', id]); return { ...conversation } },
    async listMessages(id, { before } = {}) {
      calls.push(['listMessages', id, before])
      const page = before ? messages.filter((message) => message.id < before) : messages
      return page.slice(-20)
    },
    async listConversations({ page }) { calls.push(['listConversations', page]); return page === 1 ? [{ ...conversation }] : [] },
    async sendAgentMessage(id, content) {
      calls.push(['sendAgentMessage', id, content])
      return { id: 999, content, message_type: 1, created_at: sec(2), private: false, content_attributes: {}, sender }
    },
  }
}

function fakePools(appointmentOverride = {}) {
  const pos = []
  const attended = new Map()
  const readStates = new Map()
  const clientQueries = []
  const appointment = {
    id: '42',
    cliente_telefono: TEST_PHONE,
    inicio: new Date(T0).toISOString(),
    status_cita: 'pendiente',
    cliente_nombre: 'Dante Macías',
    ...appointmentOverride,
  }
  const clientesPool = {
    queries: clientQueries,
    async query(sql, params) {
      clientQueries.push([String(sql).replace(/\s+/g, ' ').trim(), params])
      if (/SELECT DISTINCT c\.cliente_telefono/.test(sql)) {
        const dateKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Mexico_City',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(appointment.inicio))
        const key = String(appointment.cliente_telefono).replace(/\D/g, '').slice(-10)
        return {
          rows: dateKey === params[0]
            && ['pendiente', 'finalizada'].includes(appointment.status_cita)
            && params[1].includes(key)
            ? [{ cliente_telefono: appointment.cliente_telefono }]
            : [],
        }
      }
      if (/FROM citas c/.test(sql)) {
        return { rows: [{ ...appointment }] }
      }
      if (/FROM citas/.test(sql)) {
        return { rows: [{
          id: appointment.id,
          inicio: appointment.inicio,
          status_cita: appointment.status_cita,
        }] }
      }
      assert.match(sql, /FROM usuarios_chatbot/)
      const queryValue = params[0]
      const matched = Array.isArray(queryValue)
        ? queryValue.includes('4431313805')
        : String(queryValue).includes('4431313805') || /dante macias/i.test(String(queryValue))
      return { rows: matched ? [{
        telefono: TEST_PHONE,
        nombre: 'Dante Macías',
        nombre_perfil_whatsapp: 'Dante',
        id_chatwoot: '77',
      }] : [] }
    },
  }
  const pool = {
    queries: pos,
    async query(sql, params) {
      const statement = sql.replace(/\s+/g, ' ').trim()
      pos.push([statement, params])
      if (/FROM pos_chat_atendidas/.test(sql)) {
        const ids = Array.isArray(params[0]) ? params[0] : [params[0]]
        return { rows: ids.flatMap((id) => {
          const row = attended.get(Number(id))
          return row ? [{ conversation_id: id, ...row }] : []
        }) }
      }
      if (/INSERT INTO pos_chat_atendidas/.test(sql)) {
        attended.set(Number(params[0]), {
          atendida_por: params[1],
          atendida_en: new Date(T0 + 5 * 60 * 1000).toISOString(),
          deshecha_en: null,
        })
        return { rows: [] }
      }
      if (/UPDATE pos_chat_atendidas/.test(sql)) {
        const row = attended.get(Number(params[0]))
        if (row) Object.assign(row, {
          deshecha_en: new Date(T0 + 5 * 60 * 1000).toISOString(),
          deshecha_por: params[1],
        })
        return { rows: [], rowCount: row ? 1 : 0 }
      }
      if (/FROM pos_chat_lecturas/.test(sql)) {
        const row = readStates.get(`${params[0]}:${Number(params[1]?.[0])}`)
        return { rows: row ? [{ ...row, conversation_id: params[1][0] }] : [] }
      }
      if (/INSERT INTO pos_chat_lecturas/.test(sql)) {
        const key = `${params[0]}:${Number(params[1])}`
        const previous = readStates.get(key)?.leido_hasta_msg_id || 0
        readStates.set(key, {
          leido_hasta_msg_id: String(Math.max(previous, Number(params[2]))),
        })
        return { rows: [] }
      }
      if (/INSERT INTO pos_chat_replies/.test(sql)) return { rows: [{ id: 1 }] }
      if (/FROM pos_chat_replies/.test(sql)) return { rows: [{ id: '999', role: 'gerente' }] }
      return { rows: [] }
    },
  }
  return { clientesPool, pool }
}

function service(chatwoot, extra = {}, appointmentOverride = {}) {
  const { clientesPool, pool } = fakePools(appointmentOverride)
  return {
    clientesPool,
    pool,
    chat: createChatService({ chatwoot, clientesPool, pool, now: () => T0 + 5 * 60 * 1000, logger: { error() {} }, ...extra }),
  }
}

test('arma el chat del cliente buscando su conversación de WhatsApp por teléfono', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0), bot(2, '¿En qué te ayudo?', 1)] })
  const { chat } = service(chatwoot)
  const result = await chat.getChat(TEST_PHONE)
  assert.equal(result.cliente.nombre, 'Dante Macías')
  assert.equal(result.conversation.id, 500, 'debe elegir la conversación de WhatsApp, no la de correo')
  assert.deepEqual(result.messages.map((item) => item.author), ['cliente', 'bot'])
  assert.equal(result.window.open, true)
  assert.equal(result.attention.needsAttention, false)
  assert.ok(chatwoot.calls.some(([name, id]) => name === 'getContact' && id === '77'))
})

test('el punto rojo del chat sale de la solicitud de asesor', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, '🎧 Hablar con asesor', 0), bot(2, '✅ Recibimos tu solicitud.', 1)] })
  const { chat } = service(chatwoot)
  const result = await chat.getChat(TEST_PHONE)
  assert.equal(result.attention.needsAttention, true)
  assert.equal(result.attention.reason, 'asesor')
  const summary = await chat.attentionSummary()
  assert.equal(summary.count, 1)
  assert.equal(summary.items[0].telefonoKey, '4431313805')
  const inbox = await chat.inbox({ page: 1 })
  assert.equal(inbox.items[0].attention.needsAttention, true)
  assert.equal(inbox.items[0].nombre, 'Dante Macías')
  assert.equal((await chat.inbox({ page: 1, filter: 'por-atender' })).items.length, 1)
})

test('la bandeja del gerente incluye solo citas elegibles y no devuelve teléfono ni nombre de WhatsApp', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola, estoy en camino', 0)] })
  const { chat } = service(chatwoot)
  const result = await chat.inbox({ role: 'gerente' })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].citaId, 42)
  assert.equal(result.items[0].nombre, 'Dante Macías')
  assert.equal('telefono' in result.items[0], false)
  assert.equal('nombrePerfilWhatsapp' in result.items[0], false)
  assert.equal(JSON.stringify(result).includes(TEST_PHONE), false)
  assert.equal(JSON.stringify(result).includes('Dante'), true, 'el nombre registrado sí puede aparecer')
})

test('la bandeja del gerente no resuelve chats fuera de ventana ni para citas canceladas', async () => {
  const outsideChatwoot = fakeChatwoot()
  const outside = service(outsideChatwoot, {
    now: () => T0 + 61 * 60 * 1000,
  })
  assert.deepEqual(await outside.chat.inbox({ role: 'gerente' }), {
    items: [], page: 1, hasMore: false,
  })
  assert.equal(outsideChatwoot.calls.length, 0)

  const cancelledChatwoot = fakeChatwoot()
  const cancelled = service(
    cancelledChatwoot,
    {},
    { status_cita: 'cancelada' },
  )
  assert.deepEqual(await cancelled.chat.inbox({ role: 'gerente' }), {
    items: [], page: 1, hasMore: false,
  })
  assert.equal(cancelledChatwoot.calls.length, 0)
})

test('la bandeja administrativa incluye avisos operativos solo si hay cita activa hoy', async () => {
  const messages = [
    customer(1, 'No podré ir a mi cita', 0),
    bot(2, 'Gracias por avisar.', 1),
  ]
  const withAppointment = service(fakeChatwoot({ messages }))
  const pending = await withAppointment.chat.inbox({ role: 'admin', filter: 'por-atender' })
  assert.equal(pending.items.length, 1)
  assert.equal(pending.items[0].attention.reason, 'aviso')

  const withoutAppointmentChatwoot = fakeChatwoot({ messages })
  const withoutAppointment = service(withoutAppointmentChatwoot, {}, {
    inicio: new Date(T0 - 24 * 60 * 60 * 1000).toISOString(),
  })
  const result = await withoutAppointment.chat.inbox({ role: 'admin', filter: 'por-atender' })
  assert.equal(result.items.length, 0)
})

test('el chat abierto por administración muestra el mismo aviso de la cita de hoy que la lista, y se puede atender', async () => {
  const { chat } = service(fakeChatwoot({ messages: [customer(1, 'No podré ir a mi cita', 0), bot(2, 'Gracias por avisar.', 1)] }))
  assert.equal((await chat.inbox({ role: 'admin', filter: 'por-atender' })).items.length, 1)
  assert.equal((await chat.getChat(TEST_PHONE, { role: 'admin' })).attention.reason, 'aviso')
  await chat.markConversationAttended('500', { role: 'admin' })
  assert.equal((await chat.getChat(TEST_PHONE, { role: 'admin' })).attention.needsAttention, false)
})

test('la búsqueda telefónica del gerente termina sin consultar bases ni Chatwoot', async () => {
  const chatwoot = fakeChatwoot()
  const { chat, clientesPool } = service(chatwoot)
  const result = await chat.inbox({ role: 'gerente', query: '+52 144 3131 3805' })
  assert.deepEqual(result, { items: [], page: 1, hasMore: false })
  assert.equal(clientesPool.queries.length, 0)
  assert.equal(chatwoot.calls.length, 0)
})

test('la búsqueda administrativa normaliza acentos en los nombres registrados y de WhatsApp', async () => {
  const chatwoot = fakeChatwoot()
  const { chat } = service(chatwoot)
  const result = await chat.inbox({ role: 'admin', query: 'Dánté Macías' })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].nombre, 'Dante Macías')
  assert.equal(result.items[0].nombrePerfilWhatsapp, 'Dante')
})

test('la búsqueda administrativa acepta doce formatos telefónicos y compara los últimos diez dígitos', async () => {
  const variants = [
    '+52 1 443 131 3805',
    '+5214431313805',
    '5214431313805',
    '52 443 131 3805',
    '443-131-3805',
    '(443) 131-3805',
    '443.131.3805',
    '1 443 131 3805',
    '001-443-131-3805',
    '52 (1) 443-131-3805',
    '52554431313805',
    'Cliente +52 1 (443) 131-3805',
  ]
  for (const variant of variants) {
    const { chat, clientesPool } = service(fakeChatwoot())
    const result = await chat.inbox({ role: 'admin', query: variant })
    const phoneQuery = clientesPool.queries.find(([sql]) => /right\(regexp_replace/.test(sql))
    assert.equal(phoneQuery?.[1][0], '4431313805', variant)
    assert.equal(result.items.length, 1, variant)
  }
})

test('el estado de leído es independiente por rol y avanza al abrir la conversación', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(31, 'Una consulta', 0)] })
  const { chat } = service(chatwoot)
  assert.equal((await chat.inbox({ role: 'admin' })).items[0].unread, true)
  await chat.getChat(TEST_PHONE, { role: 'admin' })
  assert.equal((await chat.inbox({ role: 'admin' })).items[0].unread, false)
  assert.equal((await chat.inbox({ role: 'gerente' })).items[0].unread, true)
})

test('una respuesta humana posterior aparece en Atendidas sin mantener aviso pendiente', async () => {
  const chatwoot = fakeChatwoot({
    messages: [customer(1, '¿Me puede ayudar?', 0), agent(2, 'Claro, te apoyo.', 1)],
  })
  const { chat } = service(chatwoot)
  const result = await chat.inbox({ role: 'admin', filter: 'atendidas' })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].attended, true)
  assert.equal(result.items[0].attention.needsAttention, false)
})

test('marcar atendida permite deshacer y responder también registra la atención', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)] })
  const audits = []
  const { chat, pool } = service(chatwoot, { writeAudit: async (event) => audits.push(event) })
  await chat.markConversationAttended('500', { role: 'admin' })
  const marked = await chat.inbox({ role: 'admin', filter: 'atendidas' })
  assert.equal(marked.items.length, 1)
  assert.equal(marked.items[0].markedAttended, true)
  await chat.undoConversationAttended('500', { role: 'admin' })
  assert.equal((await chat.inbox({ role: 'admin', filter: 'atendidas' })).items.length, 0)
  assert.ok(pool.queries.some(([sql]) => sql.startsWith('UPDATE pos_chat_atendidas')))
  assert.deepEqual(audits.map((event) => event.action), ['marco_atendida', 'deshizo_atendida'])

  const responding = service(fakeChatwoot({ messages: [customer(1, 'Hola', 0)] }))
  await responding.chat.sendReply({ telefono: TEST_PHONE, role: 'admin', content: 'Te atiendo.' })
  assert.ok(responding.pool.queries.some(([sql]) => sql.startsWith('INSERT INTO pos_chat_atendidas')))
})

test('la caja detecta avisos solo para citas de hoy y devuelve IDs opacos, nunca teléfono', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Llego 5 min tarde', 0), bot(2, 'Te esperamos.', 1)] })
  const { chat } = service(chatwoot)
  const result = await chat.appointmentAttentionSummary({ role: 'admin' })
  assert.deepEqual(result, [{
    citaId: 42,
    reason: 'aviso',
    label: 'Avisó de su cita',
    since: new Date(sec(0) * 1000).toISOString(),
    conversationId: 500,
  }])
  assert.equal(JSON.stringify(result).includes(TEST_PHONE), false)
})

test('la caja del gerente solo calcula avisos dentro de la ventana de su cita', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'No podré ir a mi cita', 0)] })
  const outside = service(chatwoot, { now: () => T0 + 61 * 60 * 1000 })
  assert.deepEqual(await outside.chat.appointmentAttentionSummary({ role: 'gerente' }), [])
  assert.equal(chatwoot.calls.length, 0, 'no consulta Chatwoot fuera de ventana')

  const insideChatwoot = fakeChatwoot({ messages: [customer(1, 'No podré ir a mi cita', 0)] })
  const inside = service(insideChatwoot)
  const result = await inside.chat.appointmentAttentionSummary({ role: 'gerente' })
  assert.equal(result.length, 1)
  assert.equal(result[0].citaId, 42)
  assert.equal(result[0].ventanaHasta, new Date(T0 + 60 * 60 * 1000).toISOString())
  await assert.rejects(
    outside.chat.markAppointmentAttended('42', { role: 'gerente' }),
    (error) => error instanceof ChatError && error.code === 'fuera_de_ventana',
  )
  assert.equal(chatwoot.calls.length, 0, 'el gerente no debe tocar Chatwoot fuera de ventana')
})

test('el caso de las 17:00 se marca a las 17:02 y queda oculto a las 15:59 para gerente', async () => {
  const appointmentStart = T0 + 7 * 60 * 60 * 1000
  const conversation = fakeChatwoot({
    messages: [customer(1, '¿Puedo llegar 5 minutos tarde?', 422)],
  })
  conversation.conversation.last_activity_at = (T0 + 422 * 60 * 1000) / 1000
  const duringWindow = service(
    conversation,
    { now: () => T0 + 422 * 60 * 1000 },
    { inicio: new Date(appointmentStart).toISOString() },
  )
  const visible = await duringWindow.chat.appointmentAttentionSummary({ role: 'gerente' })
  assert.equal(visible.length, 1)
  assert.equal(visible[0].reason, 'aviso')
  assert.equal(visible[0].citaId, 42)

  const beforeWindowChatwoot = fakeChatwoot({
    messages: [customer(1, '¿Puedo llegar 5 minutos tarde?', 422)],
  })
  const beforeWindow = service(
    beforeWindowChatwoot,
    { now: () => T0 + 359 * 60 * 1000 },
    { inicio: new Date(appointmentStart).toISOString() },
  )
  assert.deepEqual(await beforeWindow.chat.appointmentAttentionSummary({ role: 'gerente' }), [])
  assert.equal(beforeWindowChatwoot.calls.length, 0)
})

test('marcar atendida apaga el aviso y deja de devolverlo en la caja', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Llego tarde', 0)] })
  const audits = []
  const { chat, pool } = service(chatwoot, { writeAudit: async (event) => audits.push(event) })
  assert.equal((await chat.appointmentAttentionSummary({ role: 'admin' })).length, 1)
  assert.deepEqual(await chat.markAppointmentAttended('42', { role: 'admin' }), { ok: true })
  assert.ok(pool.queries.some(([sql]) => sql.startsWith('INSERT INTO pos_chat_atendidas')))
  assert.deepEqual(audits, [{
    role: 'admin',
    action: 'marco_atendida',
    conversationId: 500,
    citaId: '42',
  }])
  assert.deepEqual(await chat.appointmentAttentionSummary({ role: 'admin' }), [])
})

test('responder envía un mensaje de agente humano, guarda auditoría y apaga el punto rojo', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, '🎧 Hablar con asesor', 0), bot(2, '✅ Recibimos tu solicitud.', 1)] })
  const { chat, pool } = service(chatwoot)
  assert.equal((await chat.attentionSummary()).count, 1)

  const result = await chat.sendReply({ telefono: TEST_PHONE, content: '  Hola, te atiendo yo  ', role: 'gerente' })
  assert.equal(result.ok, true)
  assert.equal(result.message.author, 'equipo')
  assert.equal(result.message.posRole, 'gerente')
  assert.equal(result.warning, undefined)
  assert.deepEqual(chatwoot.calls.find(([name]) => name === 'sendAgentMessage'), ['sendAgentMessage', 500, 'Hola, te atiendo yo'])
  const insert = pool.queries.find(([sql]) => sql.startsWith('INSERT INTO pos_chat_replies'))
  assert.deepEqual(insert[1], [500, 'gerente'])
  assert.ok(pool.queries.some(([sql, params]) => /status='enviado'/.test(sql) && params[1] === 999))

  // Chatwoot ya trae la respuesta humana: el punto rojo se apaga.
  chatwoot.conversation.last_activity_at = sec(2)
  const sent = await chatwoot.sendAgentMessage(500, 'x')
  chatwoot.calls.pop()
  const original = chatwoot.listMessages
  chatwoot.listMessages = async (...args) => [...(await original(...args)), sent]
  assert.equal((await chat.attentionSummary()).count, 0)
})

test('el historial expone metadatos de adjuntos, pero nunca la URL de Chatwoot', async () => {
  const imageMessage = {
    ...customer(11, '', 0),
    attachments: [{
      file_type: 'image',
      filename: 'foto-sintetica.jpg',
      content_type: 'image/jpeg',
      file_size: 4,
      data_url: 'http://chatwoot:3000/privado/archivo',
    }],
  }
  const chatwoot = fakeChatwoot({ messages: [imageMessage] })
  chatwoot.fetchAttachment = async (url, options) => ({
    status: 206,
    url,
    options,
  })
  const { chat } = service(chatwoot)
  const view = await chat.getChat(TEST_PHONE)
  assert.deepEqual(view.messages[0].attachments, [{
    index: 0,
    type: 'image',
    fileName: 'foto-sintetica.jpg',
    contentType: 'image/jpeg',
    size: 4,
  }])
  assert.equal(JSON.stringify(view).includes('data_url'), false)
  const file = await chat.getChatAttachment(TEST_PHONE, 11, 0, { role: 'admin', range: 'bytes=0-1' })
  assert.equal(file.response.status, 206)
  assert.equal(file.response.url, 'http://chatwoot:3000/privado/archivo')
  assert.deepEqual(file.response.options, { range: 'bytes=0-1' })
})

test('el gerente solo obtiene archivos por cita y dentro de la ventana', async () => {
  const imageMessage = {
    ...customer(12, '', 0),
    attachments: [{
      file_type: 'image',
      filename: 'imagen-sintetica.png',
      content_type: 'image/png',
      file_size: 4,
      data_url: 'http://chatwoot:3000/privado/archivo',
    }],
  }
  const chatwoot = fakeChatwoot({ messages: [imageMessage] })
  chatwoot.fetchAttachment = async () => ({ status: 200, body: null })
  const { chat } = service(chatwoot)
  const allowed = await chat.getChatAttachmentByAppointment('42', 12, 0, { role: 'gerente' })
  assert.equal(allowed.metadata.fileName, 'imagen-sintetica.png')
  await assert.rejects(
    chat.getChatAttachment(TEST_PHONE, 12, 0, { role: 'gerente' }),
    (error) => error.status === 403,
  )

  const closedChatwoot = fakeChatwoot({ messages: [imageMessage] })
  const { chat: closedChat } = service(closedChatwoot, {
    now: () => T0 + 61 * 60 * 1000,
  })
  await assert.rejects(
    closedChat.getChatAttachmentByAppointment('42', 12, 0, { role: 'gerente' }),
    (error) => error.status === 403 && error.code === 'fuera_de_ventana',
  )
  assert.equal(closedChatwoot.calls.length, 0, 'no debe consultar Chatwoot fuera de la ventana')
})

test('envía archivos dentro de la ventana, audita tipo y tamaño sin nombre ni contenido', async () => {
  const audits = []
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)] })
  let sentAttachments = null
  const send = chatwoot.sendAgentMessage
  chatwoot.sendAgentMessage = async (id, content, options) => {
    sentAttachments = options.attachments
    return send(id, content)
  }
  const { chat } = service(chatwoot, { writeAudit: async (event) => audits.push(event) })
  const result = await chat.sendAttachmentByAppointment('42', {
    role: 'gerente',
    content: 'Te comparto el archivo',
    file: {
      fileName: 'recibo-sintetico.pdf',
      contentType: 'application/pdf',
      data: Buffer.from('%PDF'),
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.message.author, 'equipo')
  assert.equal(sentAttachments[0].fileName, 'recibo-sintetico.pdf')
  assert.deepEqual(audits, [{
    role: 'gerente',
    action: 'envio_archivo',
    conversationId: 500,
    citaId: '42',
    detail: { type: 'document', size: 4 },
  }])
})

test('el gerente no envía archivos fuera de su ventana ni cuando cierra la ventana de WhatsApp', async () => {
  const image = {
    fileName: 'comprobante-sintetico.pdf',
    contentType: 'application/pdf',
    data: Buffer.from('%PDF'),
  }
  const outsideChatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)] })
  const outside = service(outsideChatwoot, {
    now: () => T0 + 61 * 60 * 1000,
  })
  await assert.rejects(
    outside.chat.sendAttachmentByAppointment('42', { role: 'gerente', file: image }),
    (error) => error.status === 403 && error.code === 'fuera_de_ventana',
  )
  assert.equal(outsideChatwoot.calls.length, 0)
  assert.equal(outside.pool.queries.some(([sql]) => sql.startsWith('INSERT INTO pos_chat_replies')), false)

  const old = { ...customer(1, 'Hola', -60 * 30), created_at: sec(-60 * 30) }
  const closedChatwoot = fakeChatwoot({ messages: [old], canReply: false })
  const closed = service(closedChatwoot)
  await assert.rejects(
    closed.chat.sendAttachmentReply({ telefono: TEST_PHONE, role: 'admin', file: image }),
    (error) => error.status === 409 && error.code === 'ventana_cerrada',
  )
  assert.equal(closedChatwoot.calls.some(([name]) => name === 'sendAgentMessage'), false)
  assert.equal(closed.pool.queries.some(([sql]) => sql.startsWith('INSERT INTO pos_chat_replies')), false)
})

test('el chat por cita oculta teléfono y nombre de WhatsApp y aplica la ventana del gerente', async () => {
  const audits = []
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)] })
  const { clientesPool, pool } = fakePools()
  const chat = createChatService({
    chatwoot,
    clientesPool,
    pool,
    now: () => T0 + 5 * 60 * 1000,
    writeAudit: async (event) => audits.push(event),
    logger: { error() {} },
  })

  const view = await chat.getChatByAppointment('42', { role: 'gerente' })
  assert.equal(view.cliente.telefono, undefined)
  assert.equal(view.cliente.nombre, 'Dante Macías')
  assert.equal(view.citaId, 42)
  assert.deepEqual(view.ventana, {
    desde: new Date(T0 - 60 * 60 * 1000).toISOString(),
    hasta: new Date(T0 + 60 * 60 * 1000).toISOString(),
  })

  const sent = await chat.sendReplyByAppointment('42', { role: 'gerente', content: 'Hola' })
  assert.equal(sent.ok, true)
  assert.deepEqual(audits, [{
    role: 'gerente',
    action: 'respondio',
    conversationId: 500,
    citaId: '42',
  }])
  const inserted = pool.queries.find(([sql]) => sql.startsWith('INSERT INTO pos_chat_replies'))
  assert.deepEqual(inserted[1], [500, 'gerente'])
})

test('el chat por cita audita y bloquea al gerente fuera de ventana sin abrir Chatwoot', async () => {
  const audits = []
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)] })
  const { clientesPool, pool } = fakePools()
  const chat = createChatService({
    chatwoot,
    clientesPool,
    pool,
    now: () => T0 + 61 * 60 * 1000,
    writeAudit: async (event) => audits.push(event),
    logger: { error() {} },
  })
  await assert.rejects(
    chat.getChatByAppointment('42', { role: 'gerente' }),
    (error) => error instanceof ChatError
      && error.status === 403
      && error.code === 'fuera_de_ventana'
      && error.details.ventana.hasta === new Date(T0 + 60 * 60 * 1000).toISOString(),
  )
  assert.equal(chatwoot.calls.length, 0)
  assert.deepEqual(audits, [{
    role: 'gerente',
    action: 'bloqueado_ventana',
    citaId: '42',
    detail: {
      windowStart: new Date(T0 - 60 * 60 * 1000).toISOString(),
      windowEnd: new Date(T0 + 60 * 60 * 1000).toISOString(),
    },
  }])
})

test('no deja escribir si la ventana de 24 horas está cerrada', async () => {
  const old = { ...customer(1, 'Hola', -60 * 30), created_at: sec(-60 * 30) }
  const chatwoot = fakeChatwoot({ messages: [old, bot(2, 'Hola', -60 * 30 + 1)], canReply: false })
  const { chat, pool } = service(chatwoot)
  const view = await chat.getChat(TEST_PHONE)
  assert.equal(view.window.open, false)
  await assert.rejects(
    chat.sendReply({ telefono: TEST_PHONE, content: 'Hola', role: 'admin' }),
    (error) => error instanceof ChatError && error.status === 409 && error.code === 'ventana_cerrada'
  )
  assert.ok(!chatwoot.calls.some(([name]) => name === 'sendAgentMessage'))
  assert.equal(pool.queries.filter(([sql]) => sql.startsWith('INSERT')).length, 0)
})

test('la lista de prueba bloquea envíos a cualquier otro número', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)] })
  const { chat } = service(chatwoot, { allowlist: parseAllowlist(TEST_PHONE) })
  await assert.rejects(
    chat.sendReply({ telefono: '+5215512345678', content: 'Hola', role: 'admin' }),
    (error) => error.status === 403 && error.code === 'fuera_de_lista_de_prueba'
  )
  assert.equal(chatwoot.calls.length, 0, 'no debe tocar Chatwoot')
  const ok = await chat.sendReply({ telefono: TEST_PHONE, content: 'Hola', role: 'admin' })
  assert.equal(ok.ok, true)
})

test('avisa si el usuario del token se ve como bot (el bot no se pausaría)', async () => {
  const chatwoot = fakeChatwoot({ messages: [customer(1, 'Hola', 0)], sender: { id: 1, name: 'UMBRA Barbería', type: 'user' } })
  const { chat } = service(chatwoot)
  const result = await chat.sendReply({ telefono: TEST_PHONE, content: 'Hola', role: 'admin' })
  assert.match(result.warning, /podría no pausarse/)
})

test('valida el mensaje y el rol antes de enviar', async () => {
  const { chat } = service(fakeChatwoot({ messages: [customer(1, 'Hola', 0)] }))
  await assert.rejects(chat.sendReply({ telefono: TEST_PHONE, content: '   ', role: 'admin' }), (error) => error.status === 400)
  await assert.rejects(chat.sendReply({ telefono: TEST_PHONE, content: 'x'.repeat(4001), role: 'admin' }), (error) => error.status === 400)
  await assert.rejects(chat.sendReply({ telefono: TEST_PHONE, content: 'Hola', role: 'invitado' }), (error) => error.status === 403)
  await assert.rejects(chat.getChat('123'), (error) => error.status === 400)
})

test('el cliente de Chatwoot manda el token en el encabezado y publica como agente sin umbra_bot', async () => {
  const requests = []
  const client = createChatwootClient({
    baseUrl: 'http://chatwoot:3000/',
    accountId: 1,
    token: 'secreto-de-prueba',
    fetchImpl: async (url, options) => {
      requests.push({ url, options })
      return { ok: true, status: 200, json: async () => ({ id: 1 }) }
    },
  })
  await client.sendAgentMessage(500, 'Hola')
  const [{ url, options }] = requests
  assert.equal(url, 'http://chatwoot:3000/api/v1/accounts/1/conversations/500/messages')
  assert.equal(options.headers.api_access_token, 'secreto-de-prueba')
  const body = JSON.parse(options.body)
  assert.deepEqual(body, { content: 'Hola', message_type: 'outgoing', private: false, content_type: 'text' })
  assert.equal(JSON.stringify(body).includes('umbra_bot'), false)

  const unconfigured = createChatwootClient({ baseUrl: 'http://x', accountId: 1, token: '' })
  await assert.rejects(unconfigured.listMessages(1), (error) => error.status === 503)
})

// ---- Bandeja rápida ----
// Chatwoot ficticio con muchas conversaciones, reloj que avanza y cuenta de llamadas.
function busyChatwoot(total = 30, { delay = 0 } = {}) {
  const clock = { t: T0 }
  const conversations = new Map()
  const counts = { listConversations: 0, listMessages: 0, getConversation: 0, simultaneous: 0, max: 0 }
  const phone = (id) => `+52144300${String(id).padStart(5, '0')}`
  const say = (id, author, content, at = clock.t) => {
    const item = conversations.get(id)
    const created = Math.floor(at / 1000)
    item.messages.push({
      id: id * 1000 + item.messages.length + 1,
      content,
      message_type: author === 'cliente' ? 0 : 1,
      created_at: created,
      private: false,
      content_attributes: author === 'bot' ? { umbra_bot: true } : {},
      sender: author === 'cliente'
        ? { id, name: `Cliente ${id}`, type: 'contact', phone_number: phone(id) }
        : author === 'bot' ? { id: 1, name: 'UMBRA Bot', type: 'agent_bot' } : { id: 9, name: 'Equipo POS', type: 'user' },
    })
    item.last_activity_at = created
    return item.messages.at(-1)
  }
  for (let id = 1; id <= total; id++) {
    conversations.set(id, { id, inbox_id: 14, can_reply: true, status: 'open', messages: [], last_activity_at: 0,
      meta: { channel: 'Channel::Whatsapp', sender: { name: `Cliente ${id}`, phone_number: phone(id) } } })
    say(id, 'cliente', 'hola', T0 - (id + 5) * 60 * 1000)
    say(id, 'bot', '¿Qué necesitas hacer?', T0 - (id + 5) * 60 * 1000 + 5000)
  }
  const track = async (name, value) => {
    counts[name]++
    counts.max = Math.max(counts.max, ++counts.simultaneous)
    await new Promise((resolve) => { setTimeout(resolve, delay) })
    counts.simultaneous--
    return structuredClone(value())
  }
  const view = ({ messages, ...conversation }) => ({ ...conversation, last_non_activity_message: messages.at(-1) })
  const chatwoot = {
    fail: false,
    async listConversations({ page }) {
      if (chatwoot.fail) throw new Error('Chatwoot caído')
      return track('listConversations', () => [...conversations.values()]
        .sort((a, b) => b.last_activity_at - a.last_activity_at).slice((page - 1) * 25, page * 25).map(view))
    },
    async listMessages(id, { before } = {}) {
      if (chatwoot.fail) throw new Error('Chatwoot caído')
      return track('listMessages', () => conversations.get(id).messages.filter((item) => !before || item.id < before).slice(-20))
    },
    async getConversation(id) { return track('getConversation', () => view(conversations.get(id))) },
    async getContact(id) { return { id, phone_number: phone(id) } },
    async searchContacts() { return [] },
    async contactConversations(id) { return [view(conversations.get(Number(id)))] },
    async sendAgentMessage(id, content) { return structuredClone(say(id, 'equipo', content)) },
  }
  const reads = new Map()
  const marks = new Map()
  const visitas = new Map() // conversación → hora de su última visita
  const clientesPool = { async query(sql, params) {
    if (/FROM usuarios_chatbot/.test(sql)) {
      return { rows: [].concat(params[0]).map((key) => ({ telefono: `+521${key}`, nombre: `Cliente ${Number(key.slice(-5))}`, id_chatwoot: String(Number(key.slice(-5))) })) }
    }
    if (/max\(inicio\)/.test(sql)) return { rows: params[2].filter((key) => visitas.has(Number(key.slice(-5)))).map((key) => ({ cliente_telefono: `+521${key}`, inicio: new Date(visitas.get(Number(key.slice(-5)))) })) }
    return { rows: [] }
  } }
  const pool = { async query(sql, params) {
    if (/INSERT INTO pos_chat_lecturas/.test(sql)) { reads.set(Number(params[1]), params[2]); return { rows: [] } }
    if (/FROM pos_chat_lecturas/.test(sql)) return { rows: params[1].filter((id) => reads.has(id)).map((id) => ({ conversation_id: id, leido_hasta_msg_id: reads.get(id) })) }
    if (/INSERT INTO pos_chat_atendidas/.test(sql)) { marks.set(Number(params[0]), { atendida_en: new Date(clock.t).toISOString(), deshecha_en: null }); return { rows: [] } }
    if (/FROM pos_chat_atendidas/.test(sql)) return { rows: [].concat(params[0]).filter((id) => marks.has(Number(id))).map((id) => ({ conversation_id: id, ...marks.get(Number(id)) })) }
    if (/INSERT INTO pos_chat_replies/.test(sql)) return { rows: [{ id: 1 }] }
    return { rows: [] }
  } }
  const chat = createChatService({ chatwoot, clientesPool, pool, inboxId: 14, now: () => clock.t, logger: { error() {} } })
  const reset = () => { for (const key of Object.keys(counts)) counts[key] = 0 }
  return { chat, chatwoot, clock, counts, say, phone, reset, conversations, visitas, wait: (ms) => { clock.t += ms } }
}

test('la bandeja no vuelve a pedir los mensajes de conversaciones sin actividad', async () => {
  const w = busyChatwoot()
  const first = await w.chat.inbox({ role: 'admin' })
  assert.equal(first.items.length, 25)
  assert.equal(w.counts.listMessages, 25)
  w.reset(); w.wait(8000)
  const second = await w.chat.inbox({ role: 'admin', fresh: true })
  assert.deepEqual(w.counts, { ...w.counts, listConversations: 1, listMessages: 0 })
  assert.deepEqual(second.items, first.items)
  w.say(20, 'cliente', 'quiero hablar con un asesor'); w.reset(); w.wait(8000)
  const third = await w.chat.inbox({ role: 'admin', fresh: true })
  assert.equal(w.counts.listMessages, 1, 'solo relee la que tuvo actividad')
  assert.equal(third.items[0].conversationId, 20)
  assert.equal(third.items[0].lastMessage.text, 'quiero hablar con un asesor')
  assert.equal(third.items[0].attention.reason, 'asesor')
})

test('al entrar contesta al instante con lo último conocido, avisa que se actualiza y la siguiente ya trae lo nuevo', async () => {
  const w = busyChatwoot(30, { delay: 5 })
  await w.chat.inbox({ role: 'admin' })
  w.wait(60 * 1000); w.say(7, 'cliente', 'ya voy para allá'); w.reset()
  const instant = await w.chat.inbox({ role: 'admin' })
  assert.equal(instant.actualizando, true)
  assert.equal(w.counts.listMessages, 0)
  assert.equal(instant.items.length, 25)
  const updated = await w.chat.inbox({ role: 'admin', fresh: true })
  assert.equal(updated.actualizando, undefined)
  assert.equal(updated.items[0].conversationId, 7)
  assert.equal(updated.items[0].lastMessage.text, 'ya voy para allá')
  assert.equal(w.counts.listConversations, 1, 'comparte la lectura que ya iba en camino')
  w.wait(6 * 60 * 1000)
  assert.equal((await w.chat.inbox({ role: 'admin' })).actualizando, undefined, 'lo muy viejo no se muestra: espera la lista nueva')
})

test('la bandeja y el contador abiertos a la vez no leen dos veces la misma conversación ni saturan Chatwoot', async () => {
  const w = busyChatwoot(120, { delay: 1 })
  await Promise.all([w.chat.inbox({ role: 'admin' }), w.chat.attentionSummary(), w.chat.inbox({ role: 'admin', filter: 'sin-leer' })])
  assert.equal(w.counts.listMessages, 120, 'una lectura por conversación')
  assert.equal(w.counts.listConversations, 5)
  assert.ok(w.counts.max <= 13, `llamadas simultáneas: ${w.counts.max}`)
  w.reset(); w.wait(20 * 1000)
  await w.chat.attentionSummary()
  assert.deepEqual([w.counts.listConversations, w.counts.listMessages], [1, 0])
})

test('el contador no pierde avisos cuando la conversación baja de la página 1 a la 2', async () => {
  const w = busyChatwoot(60)
  w.say(25, 'cliente', 'quiero hablar con un asesor', T0 - 30 * 60 * 1000 + 6000)
  assert.deepEqual((await w.chat.attentionSummary()).items.map((item) => item.conversationId), [25])
  for (let step = 1; step <= 10; step++) {
    w.wait(20 * 1000); w.say(30 + step, 'cliente', 'hola de nuevo')
    assert.deepEqual((await w.chat.attentionSummary()).items.map((item) => item.conversationId), [25], `vuelta ${step}`)
  }
})

test('quien pide atención aparece aunque haya quedado varias páginas atrás, y es el mismo número del contador', async () => {
  const w = busyChatwoot(150)
  w.say(140, 'cliente', 'quiero hablar con un asesor', T0 - 2 * 24 * 60 * 60 * 1000)
  const piden = async () => (await w.chat.inbox({ role: 'admin', filter: 'por-atender' })).items.map((item) => item.conversationId)
  assert.equal((await w.chat.inbox({ role: 'admin' })).items.some((item) => item.conversationId === 140), false, 'no está en la primera página')
  assert.deepEqual(await piden(), [140])
  assert.equal((await w.chat.attentionSummary()).count, 1)
  assert.equal((await w.chat.inbox({ role: 'admin', filter: 'por-atender' })).hasMore, false)
  await w.chat.markConversationAttended(140, { role: 'admin' })
  assert.deepEqual(await piden(), [], 'al marcarla como atendida desaparece')
  assert.equal((await w.chat.attentionSummary()).count, 0)
})

test('quien pidió un asesor y después vino ya no cuenta; quien vino antes de pedirlo, sí', async () => {
  const w = busyChatwoot()
  const pidio = T0 - 5 * 60 * 60 * 1000
  for (const id of [4, 5, 6]) w.say(id, 'cliente', 'quiero hablar con un asesor', pidio)
  w.visitas.set(4, pidio + 2 * 60 * 1000) // iba llegando a su cita
  w.visitas.set(5, pidio - 24 * 60 * 60 * 1000)
  const piden = (await w.chat.inbox({ role: 'admin', filter: 'por-atender' })).items.map((item) => item.conversationId).sort()
  assert.deepEqual(piden, [5, 6])
  assert.deepEqual((await w.chat.attentionSummary()).items.map((item) => item.conversationId).sort(), [5, 6])
  assert.equal((await w.chat.getChat(w.phone(4), { role: 'admin' })).attention.needsAttention, false)
  assert.equal((await w.chat.getChat(w.phone(6), { role: 'admin' })).attention.needsAttention, true)
})

test('el chat abierto respeta «Atendido», también en un aviso viejo, y vuelve a avisar si el cliente pide otra vez', async () => {
  const w = busyChatwoot(150)
  w.say(140, 'cliente', 'quiero hablar con un asesor', T0 - 6 * 24 * 60 * 60 * 1000)
  const chat = async () => (await w.chat.getChat(w.phone(140), { role: 'admin' })).attention.needsAttention
  assert.equal(await chat(), true)
  await w.chat.markConversationAttended(140, { role: 'admin' })
  assert.equal(await chat(), false, 'el aviso no regresa al volver a abrir el chat')
  w.wait(60 * 1000); w.say(140, 'equipo', 'Listo, quedamos atentos'); w.say(140, 'cliente', 'quiero hablar con un asesor')
  assert.equal(await chat(), true)
})

test('leer un chat y marcarlo como atendido se refleja en la siguiente consulta, sin esperar a Chatwoot', async () => {
  const w = busyChatwoot()
  w.say(3, 'cliente', 'quiero hablar con un asesor')
  const item = async () => (await w.chat.inbox({ role: 'admin' })).items.find(({ conversationId }) => conversationId === 3)
  assert.equal((await item()).unread, true)
  await w.chat.getChat(w.phone(3), { role: 'admin' })
  assert.equal((await item()).unread, false)
  assert.equal((await item()).attention.needsAttention, true)
  w.wait(1000); await w.chat.markConversationAttended(3, { role: 'admin' }); w.reset()
  assert.equal((await item()).attention.needsAttention, false)
  assert.equal((await item()).markedAttended, true)
  assert.equal(w.counts.listMessages, 0)
  assert.equal((await w.chat.attentionSummary()).count, 0)
})

test('al responder desde el POS la bandeja vuelve a leer esa conversación en ese momento', async () => {
  const w = busyChatwoot()
  await w.chat.inbox({ role: 'admin' })
  await w.chat.sendReply({ telefono: w.phone(9), content: 'Te esperamos', role: 'admin' })
  const [top] = (await w.chat.inbox({ role: 'admin' })).items
  assert.equal(top.conversationId, 9)
  assert.equal(top.lastMessage.text, 'Te esperamos')
  assert.equal(top.attended, true)
})

test('si WhatsApp rechaza un mensaje segundos después, la bandeja deja de contarlo como respondido', async () => {
  const w = busyChatwoot()
  w.wait(10 * 60 * 1000)
  const sent = w.say(4, 'equipo', 'Hola, te ayudo')
  const attended = async () => (await w.chat.inbox({ role: 'admin', fresh: true })).items.find(({ conversationId }) => conversationId === 4).attended
  assert.equal(await attended(), true)
  sent.status = 'failed'; w.wait(8000)
  assert.equal(await attended(), false)
  w.wait(2 * 60 * 1000); await attended(); w.reset(); w.wait(8000); await attended()
  assert.equal(w.counts.listMessages, 0, 'pasado un minuto ya no se vuelve a preguntar')
})

test('si Chatwoot se cae, la bandeja sigue mostrando lo último y se recupera sola', async () => {
  const w = busyChatwoot()
  await w.chat.inbox({ role: 'admin' })
  w.wait(30 * 1000); w.chatwoot.fail = true
  assert.equal((await w.chat.inbox({ role: 'admin' })).items.length, 25)
  await assert.rejects(w.chat.inbox({ role: 'admin', fresh: true }))
  w.chatwoot.fail = false; w.say(12, 'cliente', 'sigues ahí?')
  assert.equal((await w.chat.inbox({ role: 'admin', fresh: true })).items[0].conversationId, 12)
})

test('adelantar la lectura deja lista la primera entrada y se puede detener', async () => {
  const w = busyChatwoot(40)
  const stop = w.chat.keepWarm({ everyMs: 20, startMs: 0 })
  await new Promise((resolve) => { setTimeout(resolve, 120) })
  stop(); w.reset(); w.wait(20 * 1000)
  const result = await w.chat.inbox({ role: 'admin' })
  assert.equal(result.items.length, 25)
  assert.equal(w.counts.listMessages, 0)
})
