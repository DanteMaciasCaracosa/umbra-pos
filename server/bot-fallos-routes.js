// Rutas de "Fallos del bot". Se montan dentro del router /api/admin (que ya
// valida el PIN y calcula el rol) y cada ruta exige un permiso que solo tiene
// el administrador. No importa express: recibe cualquier router con get/post.
import { PERMISSIONS, requirePermission } from './auth.js'
import { BotFallosError } from './bot-fallos.js'

export function botFallosErrorResponse(error) {
  if (error instanceof BotFallosError) {
    return { status: error.status, body: { error: error.message, ...(error.code ? { code: error.code } : {}) } }
  }
  return { status: 500, body: { error: 'No se pudo completar la operación de fallos del bot.' } }
}

export function registerBotFallosRoutes(router, service, { logger = console } = {}) {
  const handle = (label, fn) => async (req, res) => {
    try {
      return res.json(await fn(req))
    } catch (error) {
      const { status, body } = botFallosErrorResponse(error)
      // Solo el código del error: el mensaje de la base puede traer datos de clientes.
      if (status >= 500) logger.error(`${label} error:`, error?.code || 'error')
      return res.status(status).json(body)
    }
  }
  const canView = requirePermission(PERMISSIONS.BOT_FALLOS_VIEW)
  const canManage = requirePermission(PERMISSIONS.BOT_FALLOS_MANAGE)

  router.get('/bot-fallos/resumen', canView, handle('GET /bot-fallos/resumen', () => service.summary()))
  router.get('/bot-fallos', canView, handle('GET /bot-fallos', (req) => service.list(req.query || {})))
  router.get('/bot-fallos/:id', canView, handle('GET /bot-fallos/:id', (req) => service.detail(req.params.id)))
  router.post('/bot-fallos/:id/descartar', canManage, handle('POST /bot-fallos/:id/descartar', (req) =>
    service.descartar(req.params.id, { nota: req.body?.nota, role: req.adminRol })))
  router.post('/bot-fallos/:id/resuelto-a-mano', canManage, handle('POST /bot-fallos/:id/resuelto-a-mano', (req) =>
    service.resolverAMano(req.params.id, { nota: req.body?.nota, role: req.adminRol })))
  router.post('/bot-fallos/:id/corregir', canManage, handle('POST /bot-fallos/:id/corregir', (req) =>
    service.corregir(req.params.id, { confirmar: req.body?.confirmar, role: req.adminRol })))
}
