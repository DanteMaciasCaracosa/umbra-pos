// Lógica pura de "Fallos del bot": estados, transiciones permitidas y cómo se
// presenta un caso al administrador. No toca la base de datos (se prueba sola).
// Las tablas bot_fallos_casos y bot_revision_estado las llena el monitor de n8n;
// el POS solo cambia el estado de un caso y muestra el avance de la corrección.

export const ESTADOS = Object.freeze(['nuevo', 'descartado', 'resuelto_a_mano', 'enviado_ia', 'arreglado'])
export const GRAVEDADES = Object.freeze(['alta', 'media', 'baja'])
export const IA_ESTADOS = Object.freeze(['en_cola', 'trabajando', 'pruebas_fallaron', 'desplegado', 'revertido', 'error'])

// Mientras la IA trabaja no se puede decidir nada más sobre el caso.
export const IA_EN_CURSO = Object.freeze(['en_cola', 'trabajando'])
// Intentos que terminaron mal: el administrador puede reintentar o cerrar el caso.
export const IA_REINTENTABLES = Object.freeze(['pruebas_fallaron', 'revertido', 'error'])

export const ACCIONES = Object.freeze({
  DESCARTAR: 'descartar',
  RESUELTO_A_MANO: 'resuelto_a_mano',
  CORREGIR: 'corregir_y_desplegar',
})

export const REVISION_MAX_HORAS = 2
const MAX_NOTA = 500
const MAX_TEXTO = 4000
const MAX_EVIDENCIA = 200
const EVIDENCIA_AUTORES = new Set(['cliente', 'bot', 'humano', 'sistema'])

export class BotFallosError extends Error {
  constructor(message, status = 400, code = undefined) {
    super(message)
    this.name = 'BotFallosError'
    this.status = status
    this.code = code
  }
}

const text = (value, max = MAX_TEXTO) => {
  if (value === null || value === undefined) return ''
  return String(value).trim().slice(0, max)
}

const isoOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

// cliente_pendiente puede venir como booleano o como texto del monitor.
export function toBool(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    return !['', 'false', 'f', '0', 'no', 'n', 'null', 'ninguno'].includes(value.trim().toLowerCase())
  }
  return false
}

// ¿Se puede ejecutar esta acción sobre el caso tal como está ahora?
export function actionAllowed(caso, action) {
  const estado = caso?.estado
  const iaEstado = caso?.ia_estado ?? null
  if (!Object.values(ACCIONES).includes(action)) return false
  if (estado === 'nuevo') return true
  return estado === 'enviado_ia' && IA_REINTENTABLES.includes(iaEstado)
}

export function actionBlockedMessage(caso) {
  const estado = caso?.estado
  if (estado === 'enviado_ia') {
    if (IA_EN_CURSO.includes(caso?.ia_estado)) return 'La IA ya está corrigiendo este caso. Espera a que termine.'
    if (caso?.ia_estado === 'desplegado') return 'La corrección ya se desplegó; el caso se cerrará solo.'
    return 'Este caso ya fue enviado a corrección.'
  }
  if (estado === 'arreglado') return 'Este caso ya está arreglado.'
  if (estado === 'descartado') return 'Este caso ya fue descartado.'
  if (estado === 'resuelto_a_mano') return 'Este caso ya se marcó como resuelto a mano.'
  return 'Este caso ya no se puede modificar.'
}

export function validateNote(raw) {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string') throw new BotFallosError('La nota debe ser texto.', 400, 'nota_invalida')
  const note = raw.trim()
  if (note.length > MAX_NOTA) throw new BotFallosError(`La nota no puede pasar de ${MAX_NOTA} caracteres.`, 400, 'nota_larga')
  return note || null
}

// Los id pueden ser números o uuid; se comparan como texto en SQL.
export function validateCaseId(raw) {
  const id = String(raw ?? '').trim()
  if (!/^[0-9a-fA-F-]{1,40}$/.test(id)) throw new BotFallosError('Caso no válido.', 400, 'id_invalido')
  return id
}

export function validateFilters(query = {}) {
  const estado = text(query.estado).toLowerCase()
  const gravedad = text(query.gravedad).toLowerCase()
  if (estado && estado !== 'todos' && !ESTADOS.includes(estado)) throw new BotFallosError('Estado no válido.', 400, 'filtro_invalido')
  if (gravedad && gravedad !== 'todas' && !GRAVEDADES.includes(gravedad)) throw new BotFallosError('Gravedad no válida.', 400, 'filtro_invalido')
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50))
  const offset = Math.max(0, Number.parseInt(query.offset, 10) || 0)
  return {
    estado: estado && estado !== 'todos' ? estado : null,
    gravedad: gravedad && gravedad !== 'todas' ? gravedad : null,
    limit,
    offset,
  }
}

// Explicación en lenguaje claro de dónde va la corrección.
export function iaMessage(caso) {
  const iaEstado = caso?.ia_estado ?? null
  if (!iaEstado) return null
  switch (iaEstado) {
    case 'en_cola': return 'En espera: la IA tomará este caso en unos momentos.'
    case 'trabajando': return 'La IA está preparando la corrección y corriendo las pruebas.'
    case 'pruebas_fallaron': return 'La corrección no pasó todas las pruebas, así que no se subió nada a producción. Puedes reintentar o resolverlo a mano.'
    case 'desplegado': return 'La corrección pasó todas las pruebas y ya está en producción.'
    case 'revertido': return 'La corrección se subió, pero se revirtió para no afectar al bot. Puedes reintentar o resolverlo a mano.'
    case 'error': return 'Ocurrió un error al intentar corregir este caso. Puedes reintentar o resolverlo a mano.'
    default: return null
  }
}

const safeUrl = (value) => {
  const url = text(value, 500)
  return /^https:\/\/[^\s]+$/i.test(url) ? url : null
}

export function normalizeEvidence(raw) {
  let list = raw
  if (typeof list === 'string') {
    try { list = JSON.parse(list) } catch { list = [] }
  }
  if (!Array.isArray(list)) return []
  return list.slice(0, MAX_EVIDENCIA).map((entry, index) => {
    const item = entry && typeof entry === 'object' ? entry : { texto: entry }
    const autor = text(item.de, 20).toLowerCase()
    return {
      id: text(item.id ?? index, 60) || String(index),
      hora: isoOrNull(item.hora),
      de: EVIDENCIA_AUTORES.has(autor) ? autor : 'sistema',
      texto: text(item.texto),
    }
  })
}

export function normalizeCase(row, { detail = false } = {}) {
  const iaEstado = IA_ESTADOS.includes(row.ia_estado) ? row.ia_estado : null
  const enCurso = row.estado === 'enviado_ia' && IA_EN_CURSO.includes(iaEstado)
  const showResult = iaEstado === 'desplegado' || iaEstado === 'revertido' || row.estado === 'arreglado'
  const puede = actionAllowed({ estado: row.estado, ia_estado: iaEstado }, ACCIONES.CORREGIR)
  const item = {
    id: String(row.id),
    ocurrioEn: isoOrNull(row.ocurrio_en),
    clienteNombre: text(row.cliente_nombre, 120),
    clienteTelefono: text(row.cliente_telefono, 40),
    origen: text(row.origen, 20),
    tipo: text(row.tipo, 120),
    gravedad: GRAVEDADES.includes(row.gravedad) ? row.gravedad : 'baja',
    resumen: text(row.resumen, 600),
    estado: ESTADOS.includes(row.estado) ? row.estado : 'nuevo',
    clientePendiente: toBool(row.cliente_pendiente),
    decididoPor: text(row.decidido_por, 60) || null,
    decididoEn: isoOrNull(row.decidido_en),
    nota: text(row.nota, MAX_NOTA) || null,
    desplegadoEn: isoOrNull(row.desplegado_en),
    ia: {
      estado: iaEstado,
      enCurso,
      mensaje: iaMessage({ ia_estado: iaEstado }),
      // El detalle de un intento anterior no se muestra mientras el nuevo no arranca.
      detalle: iaEstado && iaEstado !== 'en_cola' ? text(row.ia_detalle, 1000) || null : null,
      actualizadoEn: isoOrNull(row.ia_actualizado_en),
      commitUrl: showResult ? safeUrl(row.ia_commit_url) : null,
    },
    acciones: {
      descartar: puede,
      resolver: puede,
      corregir: puede,
      reintento: row.estado === 'enviado_ia' && IA_REINTENTABLES.includes(iaEstado),
    },
  }
  if (!detail) return item
  return {
    ...item,
    conversacionId: row.conversacion_id === null || row.conversacion_id === undefined ? null : String(row.conversacion_id),
    pidioCliente: text(row.pidio_cliente),
    hizoBot: text(row.hizo_bot),
    causaProbable: text(row.causa_probable),
    arregloPropuesto: text(row.arreglo_propuesto),
    evidencia: normalizeEvidence(row.evidencia),
  }
}

function countOf(value) {
  if (Array.isArray(value)) return value.length
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : 0
}

// Estado de la revisión horaria. Si pasan más de 2 horas sin correr, el monitor
// podría estar detenido y se avisa.
export function normalizeRevision(row, now = Date.now()) {
  if (!row) return { revisadoHasta: null, ultimaCorrida: null, conversaciones: 0, casosDetectados: 0, casosNuevos: 0, erroresIa: 0, detenido: true, horasSinCorrer: null }
  let resultado = row.ultimo_resultado
  if (typeof resultado === 'string') {
    try { resultado = JSON.parse(resultado) } catch { resultado = {} }
  }
  resultado = resultado && typeof resultado === 'object' ? resultado : {}
  const ultimaCorrida = isoOrNull(row.ultima_corrida)
  const referencia = ultimaCorrida ? Date.parse(ultimaCorrida) : null
  const horasSinCorrer = referencia === null ? null : Math.max(0, (now - referencia) / 3_600_000)
  return {
    revisadoHasta: isoOrNull(row.revisado_hasta),
    ultimaCorrida,
    conversaciones: countOf(resultado.conversaciones),
    casosDetectados: countOf(resultado.casos_detectados),
    casosNuevos: countOf(resultado.casos_nuevos),
    erroresIa: countOf(resultado.errores_ia),
    detenido: horasSinCorrer === null || horasSinCorrer > REVISION_MAX_HORAS,
    horasSinCorrer: horasSinCorrer === null ? null : Math.round(horasSinCorrer * 10) / 10,
  }
}

// Resumen de la parte de arriba y punto rojo de la navegación. Recibe solo los
// casos abiertos (nuevo / enviado_ia).
export function buildSummary(openRows, revisionRow, now = Date.now()) {
  const nuevos = openRows.filter((row) => row.estado === 'nuevo')
  const urgentes = nuevos.filter((row) => row.gravedad === 'alta' || toBool(row.cliente_pendiente))
  const pendientes = new Set(
    openRows
      .filter((row) => toBool(row.cliente_pendiente))
      .map((row) => String(row.cliente_telefono || row.id).replace(/\D/g, '').slice(-10) || String(row.id)),
  )
  return {
    nuevos: nuevos.length,
    nuevosGraves: nuevos.filter((row) => row.gravedad === 'alta').length,
    clientesPendientes: pendientes.size,
    enCorreccion: openRows.filter((row) => row.estado === 'enviado_ia' && IA_EN_CURSO.includes(row.ia_estado)).length,
    requierenAtencion: urgentes.length,
    attention: urgentes.length > 0,
    revision: normalizeRevision(revisionRow, now),
  }
}
