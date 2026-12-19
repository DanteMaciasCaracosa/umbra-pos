const normalizePhone = value => String(value || '').replace(/\D/g, '')

function normalizeProviderMessageId(value) {
  const providerMessageId = String(value || '').trim()
  return providerMessageId && providerMessageId.length <= 200 ? providerMessageId : ''
}

export function normalizeNoShowAppealStartInput(payload = {}) {
  const telefono = normalizePhone(payload.telefono)
  const providerMessageId = String(payload.providerMessageId || '').trim()
  if (!/^\d{10,15}$/.test(telefono)) return {ok:false,error:'Teléfono inválido.'}
  if (providerMessageId.length > 200) {
    return {ok:false,error:'El identificador de la notificación no es válido.'}
  }
  return {ok:true,value:{telefono,providerMessageId}}
}

export function selectUniqueNoShowAppealSource(sources = []) {
  if (!Array.isArray(sources) || sources.length === 0) {
    return {ok:false,reason:'appeal_not_found'}
  }
  if (sources.length !== 1) return {ok:false,reason:'appeal_ambiguous'}
  return {ok:true,source:sources[0]}
}

export function normalizeNoShowAppealInput(payload = {}) {
  const telefono = normalizePhone(payload.telefono)
  const providerMessageId = normalizeProviderMessageId(payload.providerMessageId)
  const justificacion = String(payload.justificacion || '').trim()
  if (!/^\d{10,15}$/.test(telefono)) return {ok:false,error:'Teléfono inválido.'}
  if (!providerMessageId) {
    return {ok:false,error:'No se recibió el identificador de la notificación apelada.'}
  }
  if (justificacion.length < 10 || justificacion.length > 1000) {
    return {ok:false,error:'La justificación debe tener entre 10 y 1000 caracteres.'}
  }
  return {ok:true,value:{telefono,providerMessageId,justificacion}}
}

export function matchesNoShowAppealSource({source,cita,telefono,providerMessageId}) {
  if (!source || !cita) return false
  const sourceStart = source.inicio == null ? null : new Date(source.inicio).getTime()
  const citaStart = cita.inicio == null ? null : new Date(cita.inicio).getTime()
  if (source.inicio != null && (!Number.isFinite(sourceStart) || sourceStart !== citaStart)) {
    return false
  }
  return String(source.cita_id) === String(cita.id)
    && normalizePhone(source.telefono) === normalizePhone(telefono)
    && normalizePhone(cita.cliente_telefono) === normalizePhone(telefono)
    && (source.legacy_unique === true
      || String(source.provider_message_id || '') === String(providerMessageId || ''))
    && String(cita.status_cita || '').toLowerCase() === 'inasistencia'
}
