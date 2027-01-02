import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ADMIN_ROUTE_POLICIES,
  canCancelAppointmentForRole,
  canUndoRegisteredRecord,
  canDeleteVisitRecord,
  canViewFinancialSummary,
  isAdminRouteAllowed,
  roleForPin,
} from './auth.js'

test('solo el servidor asigna los roles admin y gerente a sus PIN válidos', () => {
  assert.equal(roleForPin('admin-secret', 'admin-secret', 'manager-secret'), 'admin')
  assert.equal(roleForPin('manager-secret', 'admin-secret', 'manager-secret'), 'gerente')
  assert.equal(roleForPin('wrong', 'admin-secret', 'manager-secret'), null)
  assert.equal(roleForPin('', 'admin-secret', 'manager-secret'), null)
  assert.equal(canViewFinancialSummary('admin'), true)
  assert.equal(canViewFinancialSummary('gerente'), false)
  assert.equal(canViewFinancialSummary('guest'), false)
  assert.equal(canUndoRegisteredRecord('gerente', 'gerente'), true)
  assert.equal(canUndoRegisteredRecord('gerente', 'admin'), true)
  assert.equal(canUndoRegisteredRecord('admin', 'gerente'), true)
  assert.equal(canCancelAppointmentForRole('admin'), true)
  assert.equal(canCancelAppointmentForRole('gerente'), true)
  assert.equal(canCancelAppointmentForRole('guest'), false)
})

test('el chat es un permiso por rol: hoy admin y gerente pueden leer y responder', async () => {
  const { PERMISSIONS, hasPermission, permissionsForRole, requirePermission } = await import('./auth.js')
  assert.deepEqual(
    permissionsForRole('admin').sort(),
    Object.values(PERMISSIONS).sort(),
  )
  assert.deepEqual(permissionsForRole('gerente').sort(), [
    PERMISSIONS.AGENDA_READ,
    PERMISSIONS.APPOINTMENT_CANCEL,
    PERMISSIONS.VISIT_CREATE,
    PERMISSIONS.VISIT_EDIT,
    PERMISSIONS.VISIT_UNDO,
    PERMISSIONS.ATTENDANCE_CORRECT,
    PERMISSIONS.WAITLIST_READ,
    PERMISSIONS.RETARDOS_READ,
    PERMISSIONS.RETARDOS_MANAGE,
    PERMISSIONS.CHAT_READ,
    PERMISSIONS.CHAT_REPLY,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_CONSUME,
    PERMISSIONS.FAULTS_REPORT,
  ].sort())
  assert.deepEqual(permissionsForRole('guest'), [])
  assert.deepEqual(permissionsForRole('__proto__'), [])
  assert.equal(hasPermission(undefined, PERMISSIONS.CHAT_READ), false)
  // La lista devuelta es una copia: modificarla no cambia los permisos.
  permissionsForRole('gerente').length = 0
  assert.equal(hasPermission('gerente', PERMISSIONS.CHAT_REPLY), true)

  const run = (role) => {
    let nextCalled = false
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this }, json() { return this } }
    requirePermission(PERMISSIONS.CHAT_REPLY)({ adminRol: role }, res, () => { nextCalled = true })
    return { nextCalled, status: res.statusCode }
  }
  assert.deepEqual(run('admin'), { nextCalled: true, status: 200 })
  assert.deepEqual(run('gerente'), { nextCalled: true, status: 200 })
  assert.deepEqual(run(undefined), { nextCalled: false, status: 403 })
})

test('la lista blanca permite al gerente solo rutas clasificadas y deja admin con acceso total', () => {
  assert.equal(ADMIN_ROUTE_POLICIES.length, new Set(
    ADMIN_ROUTE_POLICIES.map((policy) => `${policy.method} ${policy.path}`)
  ).size)
  assert.equal(isAdminRouteAllowed('admin', 'GET', '/ruta-nueva'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/ruta-nueva'), false)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/citas'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/citas/15'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/clientes/4421234567'), false)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/chat/cita/15'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/chat/atencion/citas'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/chat/eventos'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/chat'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'POST', '/chat/cita/15/atendida'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'DELETE', '/chat/cita/15/atendida'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'POST', '/chat/15/atendida'), false)
  assert.equal(isAdminRouteAllowed('gerente', 'GET', '/chat/4421234567'), false)
})

test('el middleware de PIN calcula el rol en el servidor y rechaza PIN vacíos', async () => {
  const { createRequirePin } = await import('./auth.js')
  const run = (pin, pins = { adminPin: 'a1', gerentePin: 'g1' }) => {
    const req = { headers: pin === undefined ? {} : { 'x-umbra-pin': pin } }
    let status = 200
    const res = { status(code) { status = code; return this }, json() { return this } }
    let nextCalled = false
    createRequirePin(() => pins)(req, res, () => { nextCalled = true })
    return { role: req.adminRol, status, nextCalled }
  }
  assert.deepEqual(run('a1'), { role: 'admin', status: 200, nextCalled: true })
  assert.deepEqual(run('g1'), { role: 'gerente', status: 200, nextCalled: true })
  assert.deepEqual(run('zz'), { role: undefined, status: 401, nextCalled: false })
  assert.deepEqual(run(undefined, { adminPin: undefined, gerentePin: undefined }), { role: undefined, status: 401, nextCalled: false })
})

test('los fallos del bot son solo del administrador', async () => {
  const { PERMISSIONS, hasPermission, permissionsForRole, requirePermission } = await import('./auth.js')
  for (const permission of [PERMISSIONS.BOT_FALLOS_VIEW, PERMISSIONS.BOT_FALLOS_MANAGE]) {
    assert.equal(hasPermission('admin', permission), true)
    assert.equal(hasPermission('gerente', permission), false)
    assert.equal(hasPermission('guest', permission), false)
    assert.equal(hasPermission(undefined, permission), false)
  }
  assert.ok(!permissionsForRole('gerente').some((permission) => permission.startsWith('bot-fallos:')))
  const status = (role) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this }, json() { return this } }
    let nextCalled = false
    requirePermission(PERMISSIONS.BOT_FALLOS_MANAGE)({ adminRol: role }, res, () => { nextCalled = true })
    return [nextCalled, res.statusCode]
  }
  assert.deepEqual(status('admin'), [true, 200])
  assert.deepEqual(status('gerente'), [false, 403])
})

test('el gerente puede eliminar cualquier registro de visita (no solo los suyos)', () => {
  assert.equal(canDeleteVisitRecord('gerente'), true)
  assert.equal(canDeleteVisitRecord('admin'), true)
  assert.equal(canDeleteVisitRecord(undefined), false)
})

test('el gerente puede editar y borrar tickets con id UUID, pero no rutas con teléfono', async () => {
  const { isAdminRouteAllowed, isTicketIdSegment } = await import('./auth.js')
  const uuid = '3f2a9b1c-1234-4a5b-9c8d-0123456789ab'
  assert.equal(isTicketIdSegment(uuid), true)
  assert.equal(isAdminRouteAllowed('gerente', 'PUT', `/visitas/${uuid}`), true)
  assert.equal(isAdminRouteAllowed('gerente', 'DELETE', `/visitas/${uuid}`), true)
  assert.equal(isAdminRouteAllowed('gerente', 'PUT', '/visitas/m4x1k2-ab12cd-ef34gh'), true)
  assert.equal(isAdminRouteAllowed('gerente', 'PUT', '/visitas/4430900016'), false)
  assert.equal(isAdminRouteAllowed('gerente', 'PUT', '/visitas/52-1-443-090-0016'), false)
})
