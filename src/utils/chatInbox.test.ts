import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChatInboxItem } from '../types'
import { clearAdminPin, setAdminPin } from './adminAuth'
import {
  agregarPagina,
  bandejaInicial,
  coincideConFiltro,
  guardarBandeja,
  leerBandeja,
  precargarBandeja,
  recordarApertura,
  refrescarBandeja,
  tomarPosicion,
  unirConversaciones,
} from './chatInbox'

const chat = (id: number, minuto: number, extra: Partial<ChatInboxItem> = {}): ChatInboxItem => ({
  conversationId: id,
  nombre: `Cliente ${id}`,
  lastActivityAt: new Date(Date.UTC(2026, 11, 27, 12, minuto)).toISOString(),
  lastMessage: null,
  lastIncomingId: 0,
  lastIncomingAt: null,
  unread: false,
  attended: false,
  markedAttended: false,
  attention: { needsAttention: false, reason: null, label: null, since: null },
  ...extra,
})
const ids = (items: ChatInboxItem[]) => items.map((item) => item.conversationId)

test('unir conversaciones se queda con la versión nueva, sin repetir y en orden de actividad', () => {
  const unidas = unirConversaciones([chat(1, 10), chat(2, 9), chat(3, 8)], [chat(3, 20, { unread: true }), chat(4, 15)])
  assert.deepEqual(ids(unidas), [3, 4, 1, 2])
  assert.equal(unidas[0].unread, true)
})

test('refrescar conserva lo que ya se cargó más abajo; con una sola página la reemplaza', () => {
  const primera = { items: [chat(5, 30), chat(1, 10)], page: 1, hasMore: true }
  assert.deepEqual(ids(refrescarBandeja({ items: [chat(1, 10), chat(2, 9)], page: 1, hasMore: true }, primera).items), [5, 1])
  const larga = agregarPagina({ items: [chat(1, 10)], page: 1, hasMore: true }, { items: [chat(2, 9)], page: 2, hasMore: false })
  const refrescada = refrescarBandeja(larga, primera)
  assert.deepEqual([ids(refrescada.items), refrescada.page, refrescada.hasMore], [[5, 1, 2], 2, false])
  assert.deepEqual(refrescarBandeja(null, primera), primera)
})

test('los filtros se aplican igual que en el servidor', () => {
  const pendiente = chat(1, 1, { attention: { needsAttention: true, reason: 'asesor', label: 'Pidió un asesor', since: null } })
  assert.equal(coincideConFiltro(pendiente, 'por-atender'), true)
  assert.equal(coincideConFiltro(pendiente, 'sin-leer'), false)
  assert.equal(coincideConFiltro(chat(2, 1, { unread: true }), 'sin-leer'), true)
  assert.equal(coincideConFiltro(chat(3, 1, { attended: true }), 'atendidas'), true)
  assert.equal(coincideConFiltro(chat(4, 1), 'todas'), true)
})

test('la bandeja se recuerda en memoria, vence a los 30 minutos y se borra al salir o cambiar de sesión', () => {
  setAdminPin('uno', 'admin')
  const bandeja = { items: [chat(1, 1)], page: 1, hasMore: false }
  guardarBandeja(bandeja, 1_000)
  assert.deepEqual(leerBandeja(2_000), bandeja)
  assert.equal(leerBandeja(1_000 + 30 * 60_000), null)
  guardarBandeja(bandeja)
  setAdminPin('uno', 'admin')
  assert.ok(leerBandeja(), 'renovar la misma sesión no la borra')
  clearAdminPin()
  setAdminPin('uno', 'admin')
  assert.equal(leerBandeja(), null)
  guardarBandeja(bandeja)
  setAdminPin('dos', 'gerente')
  assert.equal(leerBandeja(), null)
  guardarBandeja(bandeja)
  assert.equal(leerBandeja(), null, 'el gerente no guarda chats en memoria')
  setAdminPin('uno', 'admin')
  assert.equal(leerBandeja(), null)
})

test('al regresar de un chat se conserva la lista y el lugar, y ya no sale como sin leer; al entrar de nuevo empieza arriba', () => {
  setAdminPin('uno', 'admin')
  const items = Array.from({ length: 40 }, (_, index) => chat(index + 1, 59 - index, { unread: true }))
  guardarBandeja({ items, page: 2, hasMore: false })
  recordarApertura(30, 1234)
  assert.equal(bandejaInicial()?.items.length, 40)
  assert.equal(bandejaInicial()?.items[29].unread, false)
  assert.equal(bandejaInicial()?.items[28].unread, true)
  assert.equal(tomarPosicion(), 1234)
  assert.equal(tomarPosicion(), 0)
  const nueva = bandejaInicial()
  assert.deepEqual([nueva?.items.length, nueva?.page, nueva?.hasMore], [25, 1, true])
  clearAdminPin()
})

test('adelantar la bandeja la deja lista una sola vez, y nada si la sesión cambió o es del gerente', async () => {
  const original = globalThis.fetch
  let llamadas = 0
  let soltar: () => void = () => undefined
  globalThis.fetch = (async () => {
    llamadas++
    await new Promise<void>((resolve) => { soltar = resolve })
    return new Response(JSON.stringify({ items: [chat(7, 1)], page: 1, hasMore: true, actualizando: true }), { status: 200 })
  }) as typeof fetch
  try {
    setAdminPin('uno', 'admin')
    let espera = precargarBandeja()
    soltar()
    await espera
    assert.deepEqual(ids(leerBandeja()?.items || []), [7])
    await precargarBandeja()
    assert.equal(llamadas, 1)
    clearAdminPin()
    setAdminPin('uno', 'admin')
    espera = precargarBandeja()
    clearAdminPin()
    setAdminPin('otro', 'admin')
    soltar()
    await espera
    assert.equal(leerBandeja(), null, 'lo que llega de otra sesión no se guarda')
    setAdminPin('dos', 'gerente')
    await precargarBandeja()
    assert.equal(llamadas, 2)
  } finally {
    globalThis.fetch = original
    clearAdminPin()
  }
})
