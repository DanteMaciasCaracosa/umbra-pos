import type { HorarioSesionGerente } from './adminAuth'

export interface DatosFueraDeHorario {
  error_code?: string
  error?: string
  abre_a?: string
  cierra_a?: string
  reabre_en?: string | null
  servidor_ahora?: string
}

export interface EstadoFueraDeHorario {
  abre: string
  cierra: string
  reabreEn: string | null
  servidorAhora: string | null
}

export function tiempoRestanteGerente(horario: HorarioSesionGerente, ahoraCliente = Date.now()) {
  const cierre = Date.parse(horario.cierraEn || '')
  if (!Number.isFinite(cierre) || !Number.isFinite(horario.diferenciaRelojMs)) return null
  return cierre - (ahoraCliente + horario.diferenciaRelojMs)
}

export function estadoFueraDeHorario(data: DatosFueraDeHorario): EstadoFueraDeHorario {
  return {
    abre: data.abre_a || '09:00',
    cierra: data.cierra_a || '19:00',
    reabreEn: data.reabre_en || null,
    servidorAhora: data.servidor_ahora || null,
  }
}

export function formatoHoraMexico(value: string | null) {
  const instant = Date.parse(value || '')
  if (!Number.isFinite(instant)) return null
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(instant)
}

export function pareceTelefono(value: string) {
  return (value.match(/\d/g) || []).length >= 10
}

const CAMPO_DE_CONTACTO = /(telefono|phone|whatsapp|telnum|contactnumber|idchatwoot|clientname|customername)/i
const PATRON_DE_NUMERO = /(?<!\d)\+?\(?\d[\d ().-]*\d\)?(?!\d)/gu

function sanearTextoGerente(value: string) {
  return value.replace(PATRON_DE_NUMERO, (candidate) => (
    (candidate.match(/\d/g) || []).length >= 10 ? '[número oculto]' : candidate
  ))
}

export function sanearDatosGerente<T>(value: T): T {
  const redact = (item: unknown): unknown => {
    if (typeof item === 'string') return sanearTextoGerente(item)
    if (typeof item === 'number' && sanearTextoGerente(String(item)) !== String(item)) {
      return '[número oculto]'
    }
    if (Array.isArray(item)) return item.map(redact)
    if (!item || typeof item !== 'object') return item
    return Object.fromEntries(Object.entries(item).flatMap(([key, nested]) => {
      if (CAMPO_DE_CONTACTO.test(key.replace(/[^a-z0-9]/gi, ''))) return []
      return [[key, redact(nested)]]
    }))
  }
  return redact(value) as T
}

export function notificarCierreGerente(data: DatosFueraDeHorario) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<EstadoFueraDeHorario>(
    'umbra:gerente-fuera-de-horario',
    { detail: estadoFueraDeHorario(data) },
  ))
}
