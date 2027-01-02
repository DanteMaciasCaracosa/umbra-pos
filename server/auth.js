import { looksLikePhoneQuery } from './gerente-policy.js'

export function roleForPin(pin, adminPin, gerentePin) {
  if (pin === adminPin) return 'admin'
  if (pin === gerentePin) return 'gerente'
  return null
}

export function canViewFinancialSummary(role) {
  return role === 'admin'
}

export function canUndoRegisteredRecord(role, registeredBy) {
  // 19-dic-2026: el gerente corrige o deshace cualquier registro, igual que el administrador.
  return role === 'admin' || role === 'gerente'
}

// Registros de visita (tickets): el gerente puede eliminar cualquiera, no solo los suyos
// (19-dic-2026, pedido de Dante). Marcar inasistencia sigue siendo solo del administrador
// (lo valida isVisitDeletionAllowedForRole).
export function canDeleteVisitRecord(role) {
  return role === 'admin' || role === 'gerente'
}

export function canCancelAppointmentForRole(role) {
  return role === 'admin' || role === 'gerente'
}

// ---- Permisos por rol ----
// Cada función nueva del POS declara aquí qué roles pueden usarla. Para darle
// al administrador algo que el gerente no tenga, basta con quitar el permiso
// del conjunto de 'gerente'. El backend siempre valida; la interfaz solo
// usa esta lista para ocultar botones.
export const PERMISSIONS = Object.freeze({
  AGENDA_READ: 'agenda:leer',
  APPOINTMENT_CANCEL: 'citas:cancelar',
  VISIT_CREATE: 'visitas:registrar',
  VISIT_EDIT: 'visitas:corregir',
  VISIT_UNDO: 'visitas:deshacer',
  // Asistió / No asistió: administrador y gerente por igual (19-dic-2026).
  ATTENDANCE_CORRECT: 'citas:corregir-asistencia',
  WAITLIST_READ: 'waitlist:leer',
  RETARDOS_READ: 'retardos:leer',
  RETARDOS_MANAGE: 'retardos:gestionar',
  CHAT_READ: 'chat:leer',
  CHAT_REPLY: 'chat:responder',
  // Fallos del bot: solo el administrador (el gerente no los ve ni los gestiona).
  BOT_FALLOS_VIEW: 'bot-fallos:ver',
  BOT_FALLOS_MANAGE: 'bot-fallos:gestionar',
  // Inventario y fallas de herramientas: el gerente consulta, gasta insumos y reporta.
  INVENTORY_READ: 'inventario:leer',
  INVENTORY_CONSUME: 'inventario:consumir',
  FAULTS_REPORT: 'fallas:reportar',
})

const ROLE_PERMISSIONS = Object.freeze({
  admin: Object.freeze(Object.values(PERMISSIONS)),
  gerente: Object.freeze([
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
  ]),
})

// Lista blanca exhaustiva. Toda ruta registrada debajo de /api/admin aparece
// aquí; una ruta nueva sin clasificación queda cerrada para el gerente.
export const ADMIN_ROUTE_POLICIES = Object.freeze([
  { method: 'POST', path: '/reset-state' },
  { method: 'POST', path: '/caja/cambios', managerPermission: PERMISSIONS.VISIT_CREATE },
  { method: 'POST', path: '/caja/cierre', managerPermission: PERMISSIONS.VISIT_CREATE },
  { method: 'POST', path: '/caja/reabrir', managerPermission: PERMISSIONS.VISIT_EDIT },
  { method: 'POST', path: '/caja/limpieza', managerPermission: PERMISSIONS.VISIT_EDIT },
  { method: 'POST', path: '/caja/gastos' },
  { method: 'PUT', path: '/caja/gastos/:gastoId' },
  { method: 'DELETE', path: '/caja/gastos/:gastoId' },
  { method: 'GET', path: '/inventario', managerPermission: PERMISSIONS.INVENTORY_READ },
  { method: 'POST', path: '/inventario/consumo', managerPermission: PERMISSIONS.INVENTORY_CONSUME },
  { method: 'POST', path: '/inventario/surtir' },
  { method: 'POST', path: '/inventario/contar' },
  { method: 'POST', path: '/inventario/minimo' },
  { method: 'POST', path: '/inventario/movimientos/:id/anular', managerPermission: PERMISSIONS.INVENTORY_CONSUME },
  { method: 'POST', path: '/inventario/movimientos/:id/borrar' },
  { method: 'GET', path: '/fallas', managerPermission: PERMISSIONS.INVENTORY_READ },
  { method: 'POST', path: '/fallas', managerPermission: PERMISSIONS.FAULTS_REPORT },
  { method: 'POST', path: '/fallas/:id/resolver' },
  { method: 'POST', path: '/barberos' },
  { method: 'PUT', path: '/barberos/:barberoId' },
  { method: 'POST', path: '/barberos/:barberoId/baja' },
  { method: 'POST', path: '/barberos/:barberoId/alta' },
  { method: 'GET', path: '/waitlist', managerPermission: PERMISSIONS.WAITLIST_READ },
  { method: 'GET', path: '/clientes' },
  { method: 'GET', path: '/clientes/:telefono' },
  { method: 'POST', path: '/clientes/:telefono/inasistencias' },
  { method: 'GET', path: '/citas', managerPermission: PERMISSIONS.AGENDA_READ },
  { method: 'GET', path: '/agenda', managerPermission: PERMISSIONS.AGENDA_READ },
  { method: 'POST', path: '/citas/:id/corregir-asistencia', managerPermission: PERMISSIONS.ATTENDANCE_CORRECT },
  { method: 'POST', path: '/visitas', managerPermission: PERMISSIONS.VISIT_CREATE },
  { method: 'PUT', path: '/visitas/:ticketId', managerPermission: PERMISSIONS.VISIT_EDIT },
  { method: 'DELETE', path: '/visitas/:ticketId', managerPermission: PERMISSIONS.VISIT_UNDO },
  { method: 'GET', path: '/citas/:id', managerPermission: PERMISSIONS.AGENDA_READ },
  { method: 'GET', path: '/clientes/:telefono/citas' },
  { method: 'POST', path: '/citas/:id/cancelar', managerPermission: PERMISSIONS.APPOINTMENT_CANCEL },
  { method: 'POST', path: '/citas/:id/inasistencia' },
  { method: 'POST', path: '/clientes/:telefono/ban' },
  { method: 'POST', path: '/clientes/:telefono/unban' },
  { method: 'POST', path: '/retardos/preview', managerPermission: PERMISSIONS.RETARDOS_MANAGE },
  { method: 'POST', path: '/retardos', managerPermission: PERMISSIONS.RETARDOS_MANAGE },
  { method: 'PUT', path: '/retardos/:id', managerPermission: PERMISSIONS.RETARDOS_MANAGE },
  { method: 'DELETE', path: '/retardos/:id', managerPermission: PERMISSIONS.RETARDOS_MANAGE },
  { method: 'GET', path: '/retardos', managerPermission: PERMISSIONS.RETARDOS_READ },
  { method: 'GET', path: '/financial-summary' },
  { method: 'GET', path: '/chat', managerPermission: PERMISSIONS.CHAT_READ },
  { method: 'GET', path: '/chat/eventos', managerPermission: PERMISSIONS.CHAT_READ },
  { method: 'GET', path: '/chat/atencion' },
  { method: 'GET', path: '/chat/atencion/citas', managerPermission: PERMISSIONS.CHAT_READ },
  { method: 'GET', path: '/chat/:telefono' },
  { method: 'POST', path: '/chat/:telefono/mensajes' },
  { method: 'GET', path: '/chat/:telefono/adjuntos/:messageId/:attachmentIndex' },
  { method: 'POST', path: '/chat/:telefono/archivos' },
  { method: 'POST', path: '/chat/:telefono/ia' },
  { method: 'GET', path: '/chat/cita/:citaId', managerPermission: PERMISSIONS.CHAT_READ },
  { method: 'POST', path: '/chat/cita/:citaId/mensajes', managerPermission: PERMISSIONS.CHAT_REPLY },
  { method: 'GET', path: '/chat/cita/:citaId/adjuntos/:messageId/:attachmentIndex', managerPermission: PERMISSIONS.CHAT_READ },
  { method: 'POST', path: '/chat/cita/:citaId/archivos', managerPermission: PERMISSIONS.CHAT_REPLY },
  { method: 'POST', path: '/chat/cita/:citaId/ia', managerPermission: PERMISSIONS.CHAT_REPLY },
  { method: 'POST', path: '/chat/cita/:citaId/atendida', managerPermission: PERMISSIONS.CHAT_REPLY },
  { method: 'DELETE', path: '/chat/cita/:citaId/atendida', managerPermission: PERMISSIONS.CHAT_REPLY },
  { method: 'POST', path: '/chat/:conversationId/atendida' },
  { method: 'DELETE', path: '/chat/:conversationId/atendida' },
  { method: 'GET', path: '/bot-fallos/resumen' },
  { method: 'GET', path: '/bot-fallos' },
  { method: 'GET', path: '/bot-fallos/:id' },
  { method: 'POST', path: '/bot-fallos/:id/descartar' },
  { method: 'POST', path: '/bot-fallos/:id/resuelto-a-mano' },
  { method: 'POST', path: '/bot-fallos/:id/corregir' },
])

// Un ticket se identifica con un UUID (hex con guiones) o con un id corto en base 36.
// Antes se rechazaba cualquier id con 10+ dígitos para no aceptar teléfonos en la URL, pero un
// UUID casi siempre trae 10+ dígitos y el gerente recibía «Tu rol no tiene permiso» al editar
// o borrar un ticket (19-dic-2026). Ahora solo se rechaza lo que parece teléfono: puros dígitos.
export function isTicketIdSegment(value) {
  const text = String(value || '')
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(text)) return false
  if (/[A-Za-z]/.test(text)) return true
  return !looksLikePhoneQuery(text)
}

function pathMatches(pattern, path) {
  const segments = pattern.split('/')
  const values = String(path || '').split('/')
  if (segments.length !== values.length) return false
  return segments.every((segment, index) => {
    const value = values[index]
    if (!segment.startsWith(':')) {
      return segment === value
    }
    const parameter = segment.slice(1)
    if (parameter === 'id' || parameter === 'citaId' || parameter === 'conversationId' || parameter === 'messageId') {
      return /^[1-9]\d*$/.test(value)
    }
    if (parameter === 'attachmentIndex') return /^\d+$/.test(value)
    if (parameter === 'ticketId') return isTicketIdSegment(value)
    return Boolean(value) && !value.includes('/')
  })
}

export function adminRoutePolicy(method, path) {
  const normalizedMethod = String(method || '').toUpperCase()
  return ADMIN_ROUTE_POLICIES.find((policy) => (
    policy.method === normalizedMethod && pathMatches(policy.path, String(path || ''))
  )) || null
}

export function isAdminRouteAllowed(role, method, path) {
  if (role === 'admin') return true
  if (role !== 'gerente') return false
  const policy = adminRoutePolicy(method, path)
  return Boolean(policy?.managerPermission && hasPermission(role, policy.managerPermission))
}

export function permissionsForRole(role) {
  return Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, role) ? [...ROLE_PERMISSIONS[role]] : []
}

export function hasPermission(role, permission) {
  return permissionsForRole(role).includes(permission)
}

// Middleware: exige un permiso sobre el rol que ya calculó el servidor a
// partir del PIN (req.adminRol). Nunca confía en un rol enviado por el cliente.
export function requirePermission(permission) {
  return function requirePermissionMiddleware(req, res, next) {
    if (hasPermission(req.adminRol, permission)) return next()
    return res.status(403).json({ error: 'Tu rol no tiene permiso para esta acción.' })
  }
}

// Middleware de PIN reutilizable: calcula el rol en el servidor en cada petición.
export function createRequirePin(getPins) {
  return function requirePin(req, res, next) {
    const pin = req.headers?.['x-umbra-pin']
    const { adminPin, gerentePin } = getPins()
    const role = typeof pin === 'string' && pin ? roleForPin(pin, adminPin, gerentePin) : null
    if (role) {
      req.adminUser = pin
      req.adminRol = role
      return next()
    }
    return res.status(401).json({ error: 'No autorizado. PIN de administrador requerido.' })
  }
}
