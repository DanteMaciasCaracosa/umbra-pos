import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ajustarInasistencias,
  banearCliente,
  desbanearCliente,
  enviarMensajeChat,
  enviarArchivoChat,
  getChatAttachment,
  solicitarAyudaIA,
  getCitas,
  getCitasPorFecha,
  getChat,
  getChatAttention,
  getChatAppointmentAttention,
  getChatInbox,
  marcarChatInboxAtendido,
  deshacerChatInboxAtendido,
  markChatAppointmentAttended,
  getCitasCliente,
  getCliente,
  getClientes,
} from './adminApi.ts'
import { clearAdminPin, setAdminPin } from './adminAuth.ts'

test('el gerente no construye ni envía rutas de contacto basadas en teléfono', async () => {
  const originalFetch = globalThis.fetch
  const requests: string[] = []
  const telefonoSintetico = '1'.repeat(10)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input))
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch

  setAdminPin('pin-de-prueba', 'gerente', [])
  try {
    const llamadasConTelefono = [
      () => getCliente(telefonoSintetico),
      () => banearCliente(telefonoSintetico, 'motivo de prueba'),
      () => desbanearCliente(telefonoSintetico),
      () => ajustarInasistencias(telefonoSintetico, 1, 'motivo de prueba'),
      () => getCitasCliente(telefonoSintetico),
      () => getChat(telefonoSintetico),
      () => enviarMensajeChat(telefonoSintetico, 'mensaje de prueba'),
    ]
    for (const llamada of llamadasConTelefono) {
      await assert.rejects(async () => llamada(), /solo está disponible para administración/)
    }
    await assert.rejects(async () => getClientes({ search: 'nombre de prueba' }), /solo está disponible para administración/)
    await assert.rejects(async () => getCitas({ cliente: telefonoSintetico }), /solo puede filtrar citas por nombre registrado/)
    await assert.rejects(async () => getCitas({ nombre: telefonoSintetico }), /solo puede filtrar citas por nombre registrado/)
    await assert.rejects(async () => getCitasPorFecha('2026-12-17', { nombre: telefonoSintetico }),
      /solo puede filtrar citas por nombre registrado/)
    await assert.rejects(async () => getCitasPorFecha(telefonoSintetico),
      /solo puede filtrar citas por nombre registrado/)
    await assert.rejects(async () => getChatInbox(1, { query: telefonoSintetico }),
      /gerente solo puede buscar por nombre registrado/)
    await assert.rejects(async () => getChatAttention(), /solo está disponible para administración/)
    assert.deepEqual(requests, [])

    setAdminPin('pin-de-prueba', 'admin', [])
    await getChat(telefonoSintetico)
    assert.match(requests[0], new RegExp(encodeURIComponent(telefonoSintetico)))
  } finally {
    clearAdminPin()
    globalThis.fetch = originalFetch
  }
})

test('el gerente consulta su bandeja por nombre y solo usa el ID de cita para atender o deshacer', async () => {
  const originalFetch = globalThis.fetch
  const requests: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input))
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  setAdminPin('pin-de-prueba', 'gerente', [])
  try {
    await getChatInbox(1, { query: 'José Álvarez', filter: 'sin-leer' })
    await marcarChatInboxAtendido({ conversationId: 123, citaId: 42 })
    await deshacerChatInboxAtendido({ conversationId: 123, citaId: 42 })
    assert.deepEqual(requests, [
      '/api/admin/chat?page=1&q=Jos%C3%A9%20%C3%81lvarez&filtro=sin-leer',
      '/api/admin/chat/cita/42/atendida',
      '/api/admin/chat/cita/42/atendida',
    ])
    assert.equal(requests.some((url) => /\d{10,}/.test(url)), false)
  } finally {
    clearAdminPin()
    globalThis.fetch = originalFetch
  }
})

test('el gerente consulta y marca avisos de citas usando solo el ID de cita', async () => {
  const originalFetch = globalThis.fetch
  const requests: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input))
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  setAdminPin('pin-de-prueba', 'gerente', [])
  try {
    await getChatAppointmentAttention()
    await markChatAppointmentAttended(12345)
    assert.deepEqual(requests, [
      '/api/admin/chat/atencion/citas',
      '/api/admin/chat/cita/12345/atendida',
    ])
    assert.equal(requests.some((url) => /\d{10,}/.test(url)), false)
  } finally {
    clearAdminPin()
    globalThis.fetch = originalFetch
  }
})

test('el gerente envía y obtiene adjuntos usando solo el ID de cita', async () => {
  const originalFetch = globalThis.fetch
  const requests: Array<{url: string; init?: RequestInit}> = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init })
    if (init?.method === 'POST') {
      return new Response('{"ok":true,"message":null}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return new Response(new Blob(['archivo sintético'], { type: 'application/pdf' }), { status: 200 })
  }) as typeof fetch
  setAdminPin('pin-de-prueba', 'gerente', [])
  try {
    const file = new File(['archivo sintético'], 'comprobante.pdf', { type: 'application/pdf' })
    await enviarArchivoChat({ citaId: 42 }, file, 'Te comparto el comprobante')
    const downloaded = await getChatAttachment({ citaId: 42 }, 72, 0)
    assert.equal(downloaded.type, 'application/pdf')
    assert.deepEqual(requests.map(({ url }) => url), [
      '/api/admin/chat/cita/42/archivos',
      '/api/admin/chat/cita/42/adjuntos/72/0',
    ])
    const uploadHeaders = requests[0].init?.headers as Record<string, string>
    assert.equal(uploadHeaders['Content-Type'], undefined)
    assert.equal(uploadHeaders['x-umbra-pin'], 'pin-de-prueba')
    assert.ok(requests[0].init?.body instanceof FormData)
    assert.equal(requests.some(({ url }) => /\d{10,}/.test(url)), false)
    assert.throws(
      () => enviarArchivoChat({ telefono: '1234567890' }, file),
      /solo está disponible para administración/,
    )
  } finally {
    clearAdminPin()
    globalThis.fetch = originalFetch
  }
})

test('el gerente solicita ayuda de redacción con el ID de cita y nunca envía el texto', async () => {
  const originalFetch = globalThis.fetch
  const requests: Array<{url: string; init?: RequestInit}> = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init })
    return new Response('{"resultado":"Borrador sugerido","restantes":98}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  setAdminPin('pin-de-prueba', 'gerente', [])
  try {
    const suggestion = await solicitarAyudaIA(
      { citaId: 42 },
      { accion: 'mejorar', texto: 'Borrador sintético' },
    )
    assert.deepEqual(suggestion, { resultado: 'Borrador sugerido', restantes: 98 })
    assert.equal(requests[0].url, '/api/admin/chat/cita/42/ia')
    assert.equal(requests[0].init?.method, 'POST')
    assert.deepEqual(JSON.parse(String(requests[0].init?.body)), {
      accion: 'mejorar',
      texto: 'Borrador sintético',
    })
    assert.equal(requests.some(({ url }) => /\d{10,}/.test(url)), false)
    assert.throws(
      () => solicitarAyudaIA({ telefono: '1234567890' }, { accion: 'sugerir' }),
      /solo está disponible para administración/,
    )
  } finally {
    clearAdminPin()
    globalThis.fetch = originalFetch
  }
})
