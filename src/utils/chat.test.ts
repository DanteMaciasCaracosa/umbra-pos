import test from 'node:test'
import assert from 'node:assert/strict'
import {
  attentionForPhone,
  chatAuthorLabel,
  chatDayLabel,
  chatPhoneKey,
  closedWindowNotice,
  formatChatTime,
  groupChatByDay,
  mergeChatMessages,
  parseWhatsappFormatting,
  relativeChatTime,
  windowUntilLabel,
} from './chat.ts'
import type { ChatMessage } from '../types/index.ts'

const message = (id: number, at: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id, at, author: 'cliente', authorName: '', posRole: null, text: `m${id}`, private: false, failed: false, ...extra,
})

// 14 dic 2026, 10:00 a.m. en Ciudad de México (UTC-6).
const NOW = Date.parse('2026-12-14T16:00:00.000Z')

test('el punto rojo de un cliente se encuentra por teléfono en cualquier formato', () => {
  const summary = { count: 1, items: [{ conversationId: 1, telefonoKey: '4431313805', reason: 'asesor' as const, label: 'Pidió hablar con un asesor', since: null }] }
  assert.equal(chatPhoneKey('+5214431313805'), '4431313805')
  assert.equal(attentionForPhone(summary, '+52 1 443 131 3805')?.reason, 'asesor')
  assert.equal(attentionForPhone(summary, '+5215512345678'), null)
  assert.equal(attentionForPhone(null, '+5214431313805'), null)
})

test('une mensajes nuevos sin repetir y en orden', () => {
  const merged = mergeChatMessages(
    [message(2, '2026-12-14T15:01:00Z'), message(1, '2026-12-14T15:00:00Z')],
    [message(3, '2026-12-14T15:02:00Z'), message(2, '2026-12-14T15:01:00Z', { text: 'editado' })]
  )
  assert.deepEqual(merged.map((item) => item.id), [1, 2, 3])
  assert.equal(merged[1].text, 'editado')
})

test('fechas y horas en hora de México', () => {
  assert.equal(formatChatTime('2026-12-14T16:05:00Z'), '10:05 a.m.')
  assert.equal(formatChatTime('2026-12-14T23:30:00Z'), '5:30 p.m.')
  assert.equal(chatDayLabel('2026-12-14T15:00:00Z', NOW), 'Hoy')
  assert.equal(chatDayLabel('2026-12-13T20:00:00Z', NOW), 'Ayer')
  // 00:30 UTC del 14 sigue siendo el 13 en México.
  assert.equal(chatDayLabel('2026-12-14T00:30:00Z', NOW), 'Ayer')
  assert.match(chatDayLabel('2026-12-01T18:00:00Z', NOW), /1.*dic.*2026/i)
  const groups = groupChatByDay([message(1, '2026-12-13T20:00:00Z'), message(2, '2026-12-14T00:30:00Z'), message(3, '2026-12-14T15:00:00Z')])
  assert.deepEqual(groups.map((group) => group.messages.map((item) => item.id)), [[1, 2], [3]])
  assert.equal(relativeChatTime('2026-12-14T15:55:00Z', NOW), '5 min')
  assert.equal(relativeChatTime('2026-12-13T20:00:00Z', NOW), 'Ayer')
})

test('formato de WhatsApp sin HTML', () => {
  assert.deepEqual(parseWhatsappFormatting('📅 *¿Qué día?* _hoy_ ~no~ <b>x</b>'), [
    { text: '📅 ' }, { text: '¿Qué día?', bold: true }, { text: ' ' }, { text: 'hoy', italic: true },
    { text: ' ' }, { text: 'no', strike: true }, { text: ' <b>x</b>' },
  ])
})

test('etiquetas de quién escribió', () => {
  assert.equal(chatAuthorLabel({ author: 'cliente', authorName: 'Dante', posRole: null }), 'Cliente')
  assert.equal(chatAuthorLabel({ author: 'bot', authorName: '', posRole: null }), 'Bot')
  assert.equal(chatAuthorLabel({ author: 'equipo', authorName: 'Ana', posRole: null }), 'Equipo · Ana')
  assert.equal(chatAuthorLabel({ author: 'equipo', authorName: 'Equipo POS', posRole: 'gerente' }), 'POS · Gerente')
})

test('aviso claro cuando la ventana de 24 h está cerrada', () => {
  assert.match(closedWindowNotice('2026-12-13T20:00:00Z', NOW), /24 horas.*Ayer, 2:00 p\.m\./s)
  assert.match(closedWindowNotice(null, NOW), /no se puede responder/)
  assert.doesNotMatch(closedWindowNotice('2026-12-13T20:00:00Z', NOW), /\.\./)
  assert.equal(windowUntilLabel('2026-12-14T23:30:00Z', NOW), 'hasta 5:30 p.m.')
  assert.equal(windowUntilLabel('2026-12-15T16:00:00Z', NOW), 'hasta mañana 10:00 a.m.')
})
