import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createAdminRouteGuard,
  createManagerHoursGuard,
  managerLoginResponse,
} from './gerente-access.js'

function fakeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

test('admin no tiene restricción de horario y el gerente queda bloqueado a las 19:00 con auditoría', async () => {
  let audit
  const guard = createManagerHoursGuard({
    now: () => Date.parse('2026-12-18T01:00:00Z'),
    writeAudit: async (event) => { audit = event },
  })
  let adminNext = false
  await guard({ adminRol: 'admin' }, fakeResponse(), () => { adminNext = true })
  assert.equal(adminNext, true)

  const res = fakeResponse()
  await guard({ adminRol: 'gerente' }, res, () => assert.fail('No debe abrir a las 19:00'))
  assert.equal(res.statusCode, 403)
  assert.equal(res.body.error_code, 'fuera_de_horario')
  assert.equal(res.body.reabre_en, '2026-12-18T15:00:00.000Z')
  assert.deepEqual(audit, { role: 'gerente', action: 'bloqueado_horario' })
})

test('el guard bloquea por defecto una ruta nueva, perfiles y estadísticas', () => {
  const guard = createAdminRouteGuard({ logger: { warn() {} } })
  for (const [method, path] of [
    ['GET', '/ruta-nueva'],
    ['GET', '/clientes'],
    ['GET', '/clientes/4421234567'],
    ['GET', '/financial-summary'],
    ['POST', '/citas/3/inasistencia'],
  ]) {
    const res = fakeResponse()
    guard({ adminRol: 'gerente', method, path }, res, () => assert.fail(`${path} no debe permitirse`))
    assert.equal(res.statusCode, 403)
  }
})

test('el gerente conserva operaciones clasificadas y las rutas de asistencia restringida piden administrador', () => {
  const guard = createAdminRouteGuard()
  for (const [method, path] of [
    ['GET', '/citas'],
    ['GET', '/citas/12'],
    ['GET', '/waitlist'],
    ['POST', '/visitas'],
    ['POST', '/citas/12/corregir-asistencia'],
    ['GET', '/chat/cita/12'],
    ['POST', '/chat/cita/12/mensajes'],
    ['GET', '/retardos'],
  ]) {
    let next = false
    guard({ adminRol: 'gerente', method, path }, fakeResponse(), () => { next = true })
    assert.equal(next, true, `${method} ${path} debe estar permitido`)
  }
  for (const path of [
    '/citas/12/inasistencia',
    '/clientes/identificador/ban',
    '/clientes/identificador/unban',
    '/clientes/identificador/inasistencias',
  ]) {
    const response = fakeResponse()
    guard({ adminRol: 'gerente', method: 'POST', path }, response, () => {})
    assert.equal(response.statusCode, 403, `${path}: debe bloquear al gerente`)
    assert.match(response.body.error, /Pídeselo a un administrador/)
  }
})

test('la sesión del gerente usa tiempos reportados por el servidor', () => {
  assert.deepEqual(managerLoginResponse({
    now: () => Date.parse('2026-12-17T15:00:00Z'),
  }), {
    abre: '09:00',
    cierra: '19:00',
    servidorAhora: '2026-12-17T15:00:00.000Z',
    cierraEn: '2026-12-18T01:00:00.000Z',
    reabreEn: '2026-12-18T15:00:00.000Z',
  })
})
