import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatEventBroker } from './chat-events.js'

test('el canal publica solo IDs opacos y no conserva contenido del webhook', () => {
  const broker = createChatEventBroker({ now: () => Date.parse('2026-12-18T18:00:00Z') })
  const received = []
  broker.subscribe((event) => received.push(event))

  assert.equal(broker.publish({
    type: 'message_created',
    conversationId: 84,
    content: 'mensaje sintético que no debe circular',
    telefono: '1111111111',
  }), true)
  assert.deepEqual(received, [{
    type: 'message_created',
    conversationId: 84,
    at: '2026-12-18T18:00:00.000Z',
  }])
  assert.equal(JSON.stringify(received).includes('mensaje sintético'), false)
  assert.equal(JSON.stringify(received).includes('1111111111'), false)
})

test('rechaza tipos de evento y referencias de conversación inválidas', () => {
  const broker = createChatEventBroker()
  assert.equal(broker.publish({ type: 'mensaje_sintético', conversationId: 84 }), false)
  assert.equal(broker.publish({ type: 'message_created', conversationId: 'x' }), false)
  assert.equal(broker.subscriberCount, 0)
})

test('desuscribir limpia la conexión del canal', () => {
  const broker = createChatEventBroker()
  const stop = broker.subscribe(() => undefined)
  assert.equal(broker.subscriberCount, 1)
  stop()
  assert.equal(broker.subscriberCount, 0)
})
