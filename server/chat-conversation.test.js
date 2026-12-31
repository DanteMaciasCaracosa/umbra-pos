import test from 'node:test'
import assert from 'node:assert/strict'
import {
  botPause,
  buildConversation,
  classifyAuthor,
  detectAttention,
  isAppointmentNoticeText,
  isAdvisorRequestText,
  messageText,
  phoneKey,
  whatsappWindow,
} from './chat-conversation.js'

const T0 = Date.parse('2026-12-14T16:00:00.000Z')
const at = (minutes) => Math.floor((T0 + minutes * 60 * 1000) / 1000)

const customer = (id, content, minutes, extra = {}) => ({
  id, content, message_type: 0, content_type: 'text', created_at: at(minutes), private: false,
  sender: { id: 77, name: 'Dante Macias', type: 'contact', phone_number: '+5214431313805' }, ...extra,
})
const bot = (id, content, minutes, extra = {}) => ({
  id, content, message_type: 1, content_type: 'text', created_at: at(minutes), private: false,
  content_attributes: { umbra_bot: true }, sender: { id: 1, name: 'UMBRA Bot', type: 'agent_bot' }, ...extra,
})
const agent = (id, content, minutes, extra = {}) => ({
  id, content, message_type: 1, content_type: 'text', created_at: at(minutes), private: false,
  content_attributes: {}, sender: { id: 5, name: 'Equipo POS', type: 'user' }, ...extra,
})

test('clasifica quién escribió cada mensaje', () => {
  assert.equal(classifyAuthor(customer(1, 'Hola', 0)), 'cliente')
  assert.equal(classifyAuthor(bot(2, 'Menú', 0)), 'bot')
  assert.equal(classifyAuthor(agent(3, 'Te atiendo', 0)), 'equipo')
  // El usuario "UMBRA Barbería" es el que usa el bot aunque no marque umbra_bot.
  assert.equal(classifyAuthor(agent(4, 'No entendí', 0, { sender: { id: 1, name: 'UMBRA Barbería', type: 'user' } })), 'bot')
  assert.equal(classifyAuthor({ id: 5, message_type: 2, content: 'Conversación resuelta' }), 'sistema')
  assert.equal(classifyAuthor({ id: 6, message_type: 'outgoing', sender_type: 'AgentBot', content: 'x' }), 'bot')
})

test('los botones y listas del bot se muestran como texto legible', () => {
  const menu = bot(10, '📅 *¿Qué día te viene bien?* 👇', 0, {
    content_type: 'input_select',
    content_attributes: {
      umbra_bot: true,
      items: [{ title: '📅 lun 2 de nov', value: 'v2:DAY:2026-11-02' }, { title: '❌ Cancelar', value: 'v2:CANCEL_DRAFT' }],
    },
  })
  const text = messageText(menu)
  assert.match(text, /¿Qué día te viene bien\?/)
  assert.match(text, /Opciones:\n• 📅 lun 2 de nov\n• ❌ Cancelar/)
  assert.doesNotMatch(text, /v2:DAY/)

  const reply = customer(11, '', 1, { content_attributes: { submitted_values: [{ title: '🎧 Hablar con asesor', value: 'HUMAN' }] } })
  assert.equal(messageText(reply), '🎧 Hablar con asesor')
  assert.equal(messageText(customer(12, '', 2, { attachments: [{ file_type: 'image' }] })), '📷 Imagen')
  assert.equal(messageText(customer(13, 'x', 2, { content_attributes: { deleted: true } })), 'Mensaje eliminado')
})

test('arma la conversación ordenada, sin repetidos y marca las respuestas del POS', () => {
  const items = buildConversation(
    [agent(3, 'Hola, soy del equipo', 5), customer(1, 'Hola', 0), bot(2, 'Bienvenido', 1), customer(1, 'Hola', 0)],
    new Map([[3, { role: 'gerente' }]])
  )
  assert.deepEqual(items.map((item) => [item.id, item.author]), [[1, 'cliente'], [2, 'bot'], [3, 'equipo']])
  assert.equal(items[2].posRole, 'gerente')
  assert.equal(items[1].posRole, null)
  assert.equal(items[0].at, new Date(at(0) * 1000).toISOString())
})

test('ventana de 24 horas de WhatsApp', () => {
  const items = buildConversation([customer(1, 'Hola', 0), bot(2, 'Hola', 1)])
  assert.equal(whatsappWindow(items, T0 + 60 * 60 * 1000).open, true)
  assert.equal(whatsappWindow(items, T0 + 25 * 60 * 60 * 1000).open, false)
  assert.equal(whatsappWindow(items, T0 + 60 * 60 * 1000, false).open, false)
  assert.equal(whatsappWindow(items, T0).closesAt, new Date(T0 + 24 * 60 * 60 * 1000).toISOString())
  // Sin mensajes del cliente se usa lo que diga Chatwoot.
  assert.equal(whatsappWindow([], T0, true).open, true)
  assert.equal(whatsappWindow([], T0, undefined).open, false)
})

test('detecta la solicitud de asesor por el botón del cliente', () => {
  assert.equal(isAdvisorRequestText('🎧 Hablar con asesor'), true)
  assert.equal(isAdvisorRequestText('Quiero hablar con una persona'), true)
  assert.equal(isAdvisorRequestText('Quiero agendar una cita'), false)
  const attention = detectAttention(buildConversation([bot(1, 'Ayuda', 0), customer(2, '🎧 Hablar con asesor', 1)]))
  assert.equal(attention.needsAttention, true)
  assert.equal(attention.reason, 'asesor')
  assert.equal(attention.label, 'Pidió hablar con un asesor')
  assert.equal(attention.since, new Date(at(1) * 1000).toISOString())
})

test('detecta problemas y quejas por la confirmación del bot', () => {
  const problem = detectAttention(buildConversation([
    customer(1, '📝 Reportar problema', 0),
    customer(2, 'Me cobraron de más', 1),
    bot(3, '✅ Recibimos tu caso. Un asesor te dará respuesta cuanto antes.', 2),
  ]))
  assert.deepEqual([problem.needsAttention, problem.reason], [true, 'problema'])
  const complaint = detectAttention(buildConversation([bot(1, '✅ Recibimos tu queja. Un asesor la revisará.', 0)]))
  assert.equal(complaint.reason, 'queja')
  // Las opciones del menú de ayuda NO cuentan como solicitud.
  const menu = detectAttention(buildConversation([bot(1, '¿En qué podemos ayudarle? 👇', 0, {
    content_type: 'input_select',
    content_attributes: { umbra_bot: true, items: [{ title: '🎧 Hablar con asesor' }, { title: '📝 Reportar problema' }] },
  })]))
  assert.equal(menu.needsAttention, false)
})

test('los avisos operativos se reconocen sin acentos y sin falsos positivos comunes', () => {
  const cases = [
    ['Llego 5 min tarde', true],
    ['YA VOY EN CAMINO', true],
    ['Me retrasaré unos minutos', true],
    ['¿Puedo llegar 5 minutos tarde?', true],
    ['Podría llegar un poco tarde', true],
    ['No podré asistir a mi cita', true],
    ['No voy a poder ir', true],
    ['No voy a poder asistir', true],
    ['No puedo asistir', true],
    ['Necesito cancelar mi cita', true],
    ['¿Puedo cancelar la cita?', true],
    ['Quiero reagendar la cita', true],
    ['¿A qué hora abren?', false],
    ['¿Hay cita por la tarde?', false],
    ['Voy a agendar una cita', false],
    ['No quiero llegar tarde', false],
    ['No quiero cancelar la cita', false],
  ]
  for (const [text, expected] of cases) {
    assert.equal(isAppointmentNoticeText(text), expected, text)
  }
})

test('el aviso solo se activa para la última entrada del cliente con cita de hoy', () => {
  const notice = customer(1, 'Llego 5 minutos tarde', 0)
  assert.equal(detectAttention(buildConversation([notice])).needsAttention, false)
  assert.deepEqual(
    detectAttention(buildConversation([notice]), { appointmentToday: true }),
    {
      needsAttention: true,
      reason: 'aviso',
      label: 'Avisó de su cita',
      since: new Date(at(0) * 1000).toISOString(),
    },
  )
  assert.equal(detectAttention(buildConversation([
    notice,
    customer(2, '¿A qué hora abren?', 1),
  ]), { appointmentToday: true }).needsAttention, false)
  assert.equal(detectAttention(buildConversation([
    notice,
    bot(2, 'Te esperamos.', 1),
  ]), { appointmentToday: true }).needsAttention, true)
  assert.equal(detectAttention(buildConversation([
    notice,
    agent(2, 'Gracias por avisar.', 1),
  ]), { appointmentToday: true }).needsAttention, false)
})

test('el punto rojo se apaga cuando alguien del equipo responde', () => {
  const base = [customer(1, '🎧 Hablar con asesor', 0), bot(2, '✅ Recibimos tu solicitud. Un asesor te atenderá lo antes posible.', 1)]
  assert.equal(detectAttention(buildConversation(base)).needsAttention, true)
  assert.equal(detectAttention(buildConversation([...base, agent(3, 'Hola, ¿en qué te ayudo?', 5)])).needsAttention, false)
  // Una nota privada o un envío fallido no cuentan como respuesta.
  assert.equal(detectAttention(buildConversation([...base, agent(3, 'nota', 5, { private: true })])).needsAttention, true)
  assert.equal(detectAttention(buildConversation([...base, agent(3, 'hola', 5, { status: 'failed' })])).needsAttention, true)
  // Una solicitud nueva después de la respuesta vuelve a prender el punto.
  const again = detectAttention(buildConversation([...base, agent(3, 'Listo', 5), customer(4, 'Hablar con asesor', 30)]))
  assert.equal(again.needsAttention, true)
  assert.equal(again.since, new Date(at(30) * 1000).toISOString())
})

test('una respuesta escrita en Chatwoot con el nombre de la barbería también cuenta; la del bot, no', () => {
  const base = [customer(1, '🎧 Hablar con asesor', 0), bot(2, '✅ Recibimos tu solicitud. Un asesor te atenderá lo antes posible.', 0)]
  const barberia = (id, content, minutes, extra = {}) => bot(id, content, minutes, { content_attributes: {}, sender: { id: 1, name: 'UMBRA Barbería', type: 'user' }, ...extra })
  const pide = (...mas) => detectAttention(buildConversation([...base, ...mas])).needsAttention
  assert.equal(pide(barberia(3, 'Hola Yael, por ahora no ofrecemos ese servicio.', 9)), false)
  assert.equal(pide(barberia(3, 'Hola Yael', 9, { status: 'failed' })), true)
  assert.equal(pide(barberia(3, 'Tenemos estos horarios', 9, { content_attributes: { umbra_bot: true } })), true)
})

test('quien pidió un asesor y después agendó, cambió o canceló por su cuenta ya no lo necesita; una queja sí espera respuesta', () => {
  const pidio = [customer(1, '🎧 Hablar con asesor', 0), bot(2, '✅ Recibimos tu solicitud. Un asesor te atenderá lo antes posible.', 0)]
  const pide = (...mas) => detectAttention(buildConversation([...pidio, ...mas]))
  for (const texto of ['✅ *¡Listo, tu cita ha sido agendada!* 👤 *Nombre:* Alan', '🚫 *¡Cita cancelada!* 📆 *Fecha:* Miércoles', '✅ *Tu cita ha sido cancelada exitosamente.*', '✅ *Tu cita ha sido modificada exitosamente*']) {
    assert.equal(pide(bot(3, texto, 20)).needsAttention, false, texto)
  }
  for (const texto of ['✅ *¡Asistencia confirmada!*', '📅 *Confirma tu cita* Estás por agendar', '⏰ *Esa cita ya pasó:* jueves', 'Opciones: • 📅 Agendar una cita • 🚫 Cancelar cita(s)']) {
    assert.equal(pide(bot(3, texto, 20)).needsAttention, true, texto)
  }
  const otra = pide(bot(3, '✅ *¡Listo, tu cita ha sido agendada!*', 20), customer(4, '🎧 Hablar con asesor', 40))
  assert.deepEqual([otra.needsAttention, otra.since], [true, new Date(at(40) * 1000).toISOString()])
  const queja = detectAttention(buildConversation([bot(1, '✅ Recibimos tu queja. Un asesor la revisará.', 0), bot(2, '✅ *¡Listo, tu cita ha sido agendada!*', 20)]))
  assert.equal(queja.needsAttention, true)
})

test('pausa aproximada del bot tras un mensaje humano', () => {
  const items = buildConversation([customer(1, 'Hola', 0), agent(2, 'Hola', 1)])
  assert.equal(botPause(items, T0 + 5 * 60 * 1000, 15).active, true)
  assert.equal(botPause(items, T0 + 17 * 60 * 1000, 15).active, false)
  assert.equal(botPause(buildConversation([customer(1, 'Hola', 0)]), T0).active, false)
})

test('clave de teléfono tolera +52, +521 y formato libre', () => {
  assert.equal(phoneKey('+5214431313805'), '4431313805')
  assert.equal(phoneKey('52 443 131 3805'), '4431313805')
  assert.equal(phoneKey('443-131-3805'), '4431313805')
  assert.equal(phoneKey('123'), '')
})
