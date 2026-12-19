// Formato de fecha y hora de citas. Si el dato llega mal, se dice en palabras:
// nunca se muestra «Invalid Date».
const ZONA = 'America/Mexico_City'

const instante = (valor: unknown): Date | null => {
  if (typeof valor !== 'string' && typeof valor !== 'number') return null
  if (valor === '') return null
  const fecha = new Date(valor)
  return Number.isNaN(fecha.getTime()) ? null : fecha
}

export const formatTimeMexico = (valor: unknown): string => instante(valor)?.toLocaleTimeString('es-MX', {
  timeZone: ZONA, hour: 'numeric', minute: '2-digit', hour12: true,
}) ?? 'Sin hora'

export const formatDateMexico = (valor: unknown): string => instante(valor)?.toLocaleDateString('es-MX', {
  timeZone: ZONA, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}) ?? 'Fecha no disponible'
