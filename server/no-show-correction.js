const safeCount = (value) => {
  const count = Number(value)
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
}

export const NO_SHOWS_TO_BLOCK = 2
export const MAX_MANUAL_NO_SHOWS = 2

export function validateManualNoShowCount(value) {
  if (value === null || value === undefined || String(value).trim() === '') {
    return {ok:false, error:'El número de inasistencias es obligatorio.'}
  }
  const count = Number(value)
  if (!Number.isInteger(count) || count < 0 || count > MAX_MANUAL_NO_SHOWS) {
    return {ok:false, error:`El número de inasistencias debe ser un entero entre 0 y ${MAX_MANUAL_NO_SHOWS}.`}
  }
  return {ok:true, value:count}
}

export function validateManualNoShowReason(value, minLength = 5) {
  if (typeof value !== 'string') {
    return {ok:false,error:'Explica el motivo del ajuste (mínimo 5 caracteres).'}
  }
  const text = value.trim()
  if (text.length < minLength) {
    return {ok:false,error:`Explica el motivo del ajuste (mínimo ${minLength} caracteres).`}
  }
  return {ok:true,text}
}

export function shouldAutoBanForNoShows({inasistencias, estado}) {
  return safeCount(inasistencias) >= NO_SHOWS_TO_BLOCK && estado !== 'baneado'
}

export function calculateNoShowCorrectionCounts({inasistencias, totalCitas}) {
  return {
    inasistencias: Math.max(0, safeCount(inasistencias) - 1),
    totalCitas: safeCount(totalCitas) + 1,
  }
}

export function shouldReverseAutomaticBan({wasBanned, inasistencias, lastAction, lastAdminUser}) {
  return wasBanned === true
    && safeCount(inasistencias) < NO_SHOWS_TO_BLOCK
    && lastAction === 'ban'
    && lastAdminUser === 'auto:inasistencia'
}

export function manualNoShowBanTransition({estado, inasistencias, lastAction, lastAdminUser}) {
  const count = safeCount(inasistencias)
  const shouldUnban = shouldReverseAutomaticBan({
    wasBanned:estado==='baneado', inasistencias:count, lastAction, lastAdminUser,
  })
  return {
    shouldBan:estado!=='baneado' && count>=NO_SHOWS_TO_BLOCK,
    shouldUnban,
  }
}

export function manualNoShowBanNotificationPayload({shouldBan, telefono, motivo}) {
  if (shouldBan !== true) return null
  return {
    tipo:'ban_manual',
    telefono,
    motivo:String(motivo || 'Bloqueado por el equipo de UMBRA.'),
  }
}
