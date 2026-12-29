import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChatInboxItem } from '../types'
import { buscarConversacion, leerEnlaceChat } from './enlaceChat'

const chat = (conversationId: number) => ({ conversationId, nombre: `Cliente ${conversationId}` }) as ChatInboxItem

test('lee solo un número de conversación', () => {
  assert.equal(leerEnlaceChat('?chat=3081'), 3081)
  assert.equal(leerEnlaceChat('?otro=1&chat=7'), 7)
  for (const mala of ['', '?', '?chat=', '?chat=0', '?chat=-3', '?chat=3.5', '?chat=03', '?chat=abc', '?chat=1e3', '?chat=%2B5214431313805', '?chat=5214431313805', '?chats=9', '?chat=1<b>']) {
    assert.equal(leerEnlaceChat(mala), null, mala)
  }
})

test('busca página por página y se detiene al encontrarla', async () => {
  const pedidas: Array<[number, boolean | undefined]> = []
  const cargar = async (page = 1, params: { fresco?: boolean } = {}) => {
    pedidas.push([page, params.fresco])
    return { items: [chat(page * 10), chat(page * 10 + 1)], page, hasMore: page < 4 }
  }
  assert.equal((await buscarConversacion(11, cargar))?.conversationId, 11)
  assert.deepEqual(pedidas.splice(0), [[1, true]], 'la primera página se pide al día')
  assert.equal((await buscarConversacion(31, cargar))?.conversationId, 31)
  assert.deepEqual(pedidas.splice(0), [[1, true], [2, false], [3, false]])
  assert.equal(await buscarConversacion(999, cargar), null)
  assert.equal(pedidas.length, 4, 'no pide páginas que no existen')
})

test('no recorre todo el historial', async () => {
  let pedidas = 0
  const cargar = async (page = 1) => {
    pedidas += 1
    return { items: [chat(page)], page, hasMore: true }
  }
  assert.equal(await buscarConversacion(5000, cargar), null)
  assert.equal(pedidas, 8)
})

test('si no hay conexión, el error llega a la pantalla', async () => {
  await assert.rejects(buscarConversacion(1, async () => { throw new Error('sin conexión') }), /sin conexión/)
})
