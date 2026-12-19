import type { BotFalloItem, BotFallosRevision, FalloEstado, FalloGravedad, FalloIaEstado } from '../types'

const MEXICO_TZ = 'America/Mexico_City'

export type Tono = 'rojo' | 'ambar' | 'verde' | 'gris' | 'oscuro'

export const GRAVEDAD_LABEL: Record<FalloGravedad, string> = { alta: 'Alta', media: 'Media', baja: 'Baja' }

export const GRAVEDAD_TONO: Record<FalloGravedad, Tono> = { alta: 'rojo', media: 'ambar', baja: 'gris' }

export const FILTRO_ESTADOS: Array<{ id: FalloEstado | ''; label: string }> = [
  { id: '', label: 'Todos' },
  { id: 'nuevo', label: 'Nuevos' },
  { id: 'enviado_ia', label: 'En corrección' },
  { id: 'arreglado', label: 'Arreglados' },
  { id: 'resuelto_a_mano', label: 'Resueltos a mano' },
  { id: 'descartado', label: 'Descartados' },
]

export const FILTRO_GRAVEDADES: Array<{ id: FalloGravedad | ''; label: string }> = [
  { id: '', label: 'Todas' },
  { id: 'alta', label: 'Alta' },
  { id: 'media', label: 'Media' },
  { id: 'baja', label: 'Baja' },
]

const IA_LABEL: Record<FalloIaEstado, { label: string; tono: Tono }> = {
  en_cola: { label: 'En cola', tono: 'oscuro' },
  trabajando: { label: 'Corrigiendo', tono: 'oscuro' },
  pruebas_fallaron: { label: 'Pruebas fallaron', tono: 'rojo' },
  desplegado: { label: 'Desplegado', tono: 'verde' },
  revertido: { label: 'Revertido', tono: 'ambar' },
  error: { label: 'Error al corregir', tono: 'rojo' },
}

// Etiqueta corta del estado de un caso; si la IA lo tiene, manda su avance.
export const estadoBadge = (caso: Pick<BotFalloItem, 'estado' | 'ia'>): { label: string; tono: Tono } => {
  if (caso.estado === 'enviado_ia' && caso.ia.estado) return IA_LABEL[caso.ia.estado]
  switch (caso.estado) {
    case 'nuevo': return { label: 'Nuevo', tono: 'rojo' }
    case 'arreglado': return { label: 'Arreglado', tono: 'verde' }
    case 'resuelto_a_mano': return { label: 'Resuelto a mano', tono: 'gris' }
    case 'descartado': return { label: 'Descartado', tono: 'gris' }
    default: return { label: 'En corrección', tono: 'oscuro' }
  }
}

// El aviso de cliente sin atender solo importa mientras el caso sigue abierto.
export const clienteSinAtender = (caso: Pick<BotFalloItem, 'estado' | 'clientePendiente'>): boolean =>
  caso.clientePendiente && (caso.estado === 'nuevo' || caso.estado === 'enviado_ia')

export type PasoEstado = 'hecho' | 'actual' | 'pendiente' | 'fallo'

// Pasos del avance de la corrección para mostrarlos en vivo.
export const iaPasos = (caso: Pick<BotFalloItem, 'estado' | 'ia'>): Array<{ id: string; label: string; estado: PasoEstado }> => {
  const base = [
    { id: 'cola', label: 'En cola' },
    { id: 'correccion', label: 'Corrigiendo' },
    { id: 'pruebas', label: 'Pruebas' },
    { id: 'produccion', label: 'En producción' },
  ]
  const ia = caso.ia.estado
  if (!ia && caso.estado !== 'arreglado') return []
  // Posición del paso actual y si ese paso terminó mal.
  let actual = 0
  let fallo = false
  if (caso.estado === 'arreglado' || ia === 'desplegado') actual = 4
  else if (ia === 'en_cola') actual = 0
  else if (ia === 'trabajando') actual = 1
  else if (ia === 'pruebas_fallaron') { actual = 2; fallo = true }
  else if (ia === 'revertido') { actual = 3; fallo = true }
  else if (ia === 'error') { actual = 1; fallo = true }
  return base.map((paso, index) => ({
    ...paso,
    estado: index < actual ? 'hecho' : index === actual ? (fallo ? 'fallo' : 'actual') : 'pendiente',
  }))
}

export const formatFalloFecha = (iso: string | null): string => {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: MEXICO_TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
  })
    .format(new Date(iso))
    .replace(/\s?a\.?\s?m\.?/i, ' a.m.')
    .replace(/\s?p\.?\s?m\.?/i, ' p.m.')
}

export const haceTiempo = (iso: string | null, nowMs = Date.now()): string => {
  const at = Date.parse(iso || '')
  if (!Number.isFinite(at)) return ''
  const minutos = Math.max(0, Math.floor((nowMs - at) / 60_000))
  if (minutos < 1) return 'hace un momento'
  if (minutos < 60) return `hace ${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `hace ${horas} h`
  const dias = Math.floor(horas / 24)
  return dias === 1 ? 'hace 1 día' : `hace ${dias} días`
}

export const revisionTexto = (revision: BotFallosRevision | null | undefined, nowMs = Date.now()): string => {
  if (!revision || !revision.ultimaCorrida) return 'Todavía no hay una revisión registrada.'
  const conversaciones = revision.conversaciones === 1 ? '1 conversación' : `${revision.conversaciones} conversaciones`
  return `Última revisión ${haceTiempo(revision.ultimaCorrida, nowMs)} · ${conversaciones} revisadas`
}

export const revisionAviso = (revision: BotFallosRevision | null | undefined, nowMs = Date.now()): string | null => {
  if (!revision) return null
  if (!revision.ultimaCorrida) return 'El monitor no ha registrado ninguna revisión. Podría estar detenido.'
  if (!revision.detenido) return null
  return `La última revisión fue ${haceTiempo(revision.ultimaCorrida, nowMs)}. El monitor podría estar detenido.`
}

export const evidenciaAutor = (de: 'cliente' | 'bot' | 'humano' | 'sistema'): string => {
  if (de === 'cliente') return 'Cliente'
  if (de === 'bot') return 'Bot'
  if (de === 'humano') return 'Equipo'
  return 'Sistema'
}
