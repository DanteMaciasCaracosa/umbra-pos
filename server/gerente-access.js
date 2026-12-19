import { isAdminRouteAllowed } from './auth.js'
import { checkAccessHours } from './gerente-policy.js'

async function recordAudit(writeAudit, event, logger) {
  if (!writeAudit) return
  try {
    await writeAudit(event)
  } catch (error) {
    logger.error('No se pudo guardar la auditoría de permisos:', error?.code || 'error')
  }
}

export function createManagerHoursGuard({
  now = () => Date.now(),
  openAt,
  closeAt,
  writeAudit,
  logger = console,
} = {}) {
  return async function managerHoursGuard(req, res, next) {
    if (req.adminRol !== 'gerente') return next()
    const instant = now()
    const horario = checkAccessHours(instant, { openAt, closeAt })
    if (horario.open) return next()

    await recordAudit(writeAudit, { role: 'gerente', action: 'bloqueado_horario' }, logger)
    return res.status(403).json({
      error_code: 'fuera_de_horario',
      error: 'El acceso del gerente está disponible de 9:00 a. m. a 7:00 p. m.',
      abre_a: horario.abreA,
      cierra_a: horario.cierraA,
      reabre_en: horario.reabreEn,
      servidor_ahora: new Date(instant).toISOString(),
    })
  }
}

export function createAdminRouteGuard({ logger = console } = {}) {
  return function adminRouteGuard(req, res, next) {
    if (req.adminRol !== 'gerente') return next()
    if (isAdminRouteAllowed(req.adminRol, req.method, req.path)) return next()

    const restrictedNoShow = (
      /^\/clientes\/[^/]+\/(?:ban|unban|inasistencias)$/.test(req.path)
      || /^\/citas\/[^/]+\/inasistencia$/.test(req.path)
    )
    if (restrictedNoShow) {
      return res.status(403).json({
        error: 'Solo un administrador puede hacerlo. Pídeselo a un administrador.',
      })
    }

    // No se devuelve ni registra la URL: puede contener un teléfono.
    logger.warn?.('Se bloqueó una ruta no autorizada para el gerente.')
    return res.status(403).json({ error: 'Tu rol no tiene permiso para esta acción.' })
  }
}

export function managerLoginResponse({ now = Date.now(), openAt, closeAt } = {}) {
  const instant = typeof now === 'function' ? now() : now
  const horario = checkAccessHours(instant, { openAt, closeAt })
  const reopen = horario.cierraEn
    ? checkAccessHours(Date.parse(horario.cierraEn) + 1000, { openAt, closeAt }).reabreEn
    : null
  return {
    abre: horario.abreA,
    cierra: horario.cierraA,
    servidorAhora: new Date(instant).toISOString(),
    cierraEn: horario.cierraEn,
    reabreEn: reopen,
  }
}
