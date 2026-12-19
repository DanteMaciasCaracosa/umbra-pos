import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sanitizeManagerOutput,
  sanitizeManagerRequest,
  sanitizeManagerResponse,
  sanitizeManagerText,
} from './sanitize-output.js'

test('oculta datos personales sin eliminar identificadores opacos ni datos operativos', () => {
  assert.deepEqual(sanitizeManagerOutput({
    cliente_telefono: '4421234567',
    clientPhone: '4421234567',
    telefono: '4421234567',
    nombre_perfil_whatsapp: 'Perfil',
    whatsappName: 'Perfil',
    clientName: 'Nombre personal de prueba',
    customer_name: 'Nombre alternativo de prueba',
    citaId: 1234,
    conversationId: 987654,
    nombre: 'Diego Mendoza',
  }), {
    citaId: 1234,
    conversationId: 987654,
    nombre: 'Diego Mendoza',
  })
})

test('oculta también secuencias largas representadas como números JSON', () => {
  assert.deepEqual(sanitizeManagerOutput({
    datoOperativo: 987654321,
    valorNoIdentificado: 1234567890,
  }), {
    datoOperativo: 987654321,
    valorNoIdentificado: '[número oculto]',
  })
})

test('reemplaza teléfonos consecutivos o separados por espacios, guiones y paréntesis', () => {
  for (const phone of ['4421234567', '+52 443 123 4567', '(443) 123-4567', '52-443-123-4567']) {
    assert.equal(sanitizeManagerText(`Contacto ${phone}.`), 'Contacto [número oculto].')
  }
  assert.equal(sanitizeManagerText('Cita 1234 del 17-12-2026'), 'Cita 1234 del 17-12-2026')
})

test('sanea anidados, listas y errores; no modifica la entrada original', () => {
  const input = {
    error: 'No se pudo contactar al 442 123 4567',
    nested: [{ phone_number: '4421234567', texto: 'Me marcas al 443-123-4567' }],
  }
  const output = sanitizeManagerOutput(input)
  assert.deepEqual(output, {
    error: 'No se pudo contactar al [número oculto]',
    nested: [{ texto: 'Me marcas al [número oculto]' }],
  })
  assert.equal(input.nested[0].phone_number, '4421234567')
})

test('el middleware sanea JSON y encabezados para gerente, sin tocar admin', () => {
  const makeResponse = () => {
    const headers = {}
    let body
    const res = {
      headers,
      set(name, value) {
        if (typeof name === 'object') Object.assign(headers, name)
        else headers[name] = value
        return res
      },
      setHeader(name, value) { headers[name] = value; return res },
      json(value) { body = value; return body },
      getBody: () => body,
    }
    return res
  }
  const gerenteResponse = makeResponse()
  sanitizeManagerResponse({ adminRol: 'gerente' }, gerenteResponse, () => undefined)
  gerenteResponse.set('Location', '/chat/4421234567')
  gerenteResponse.setHeader('Content-Disposition', 'attachment; filename="4421234567.txt"')
  gerenteResponse.json({ cliente_telefono: '4421234567', mensaje: '442 123 4567' })
  assert.equal(gerenteResponse.headers.Location, '/chat/[número oculto]')
  assert.equal(gerenteResponse.headers['Content-Disposition'], 'attachment; filename="[número oculto].txt"')
  assert.deepEqual(gerenteResponse.getBody(), { mensaje: '[número oculto]' })

  const adminResponse = makeResponse()
  sanitizeManagerResponse({ adminRol: 'admin' }, adminResponse, () => undefined)
  adminResponse.json({ telefono: '4421234567' })
  assert.deepEqual(adminResponse.getBody(), { telefono: '4421234567' })
})

test('sanea los cuerpos JSON entrantes del gerente antes de procesarlos', () => {
  const request = {
    adminRol: 'gerente',
    body: {
      clientPhone: '4421234567',
      notes: 'Dato sintético 442 123 4567',
      clientName: 'Nombre personal de prueba',
      nested: { telefono: '4421234567', nota: 'Visita de prueba' },
    },
  }
  sanitizeManagerRequest(request, {}, () => undefined)
  assert.deepEqual(request.body, {
    notes: 'Dato sintético [número oculto]',
    nested: { nota: 'Visita de prueba' },
  })
})

test('el gerente recibe las fechas de la base de datos como texto, no como objeto vacío', () => {
  // Así llegan de PostgreSQL: objetos Date, también dentro de listas.
  const cita = {
    id: 7,
    inicio: new Date('2026-12-18T19:00:00.000Z'),
    fin: new Date('2026-12-18T19:20:00.000Z'),
    fecha_creacion: new Date('2026-12-10T15:00:00.000Z'),
    historial: [{ inicio: new Date('2026-11-20T18:00:00.000Z'), status_cita: 'finalizada' }],
    visit_registered_at: null,
  }
  const limpia = sanitizeManagerOutput(cita)
  assert.equal(limpia.inicio, '2026-12-18T19:00:00.000Z')
  assert.equal(limpia.historial[0].inicio, '2026-11-20T18:00:00.000Z')
  // Sin campos privados, el gerente debe recibir exactamente lo mismo que viaja para el admin.
  assert.equal(JSON.stringify(limpia), JSON.stringify(cita))
})

test('la respuesta del gerente conserva fechas y sigue ocultando teléfonos', () => {
  let enviado
  const res = {
    json: (body) => { enviado = JSON.parse(JSON.stringify(body)) },
    set: () => undefined,
    setHeader: () => undefined,
  }
  sanitizeManagerResponse({ adminRol: 'gerente' }, res, () => undefined)
  res.json({
    data: [{ inicio: new Date('2026-12-18T19:00:00.000Z'), cliente_telefono: '5214421234567', nota: 'Llamar al 442 123 4567' }],
    mala: new Date('no-es-fecha'),
  })
  assert.deepEqual(enviado, {
    data: [{ inicio: '2026-12-18T19:00:00.000Z', nota: 'Llamar al [número oculto]' }],
    mala: null,
  })
})
