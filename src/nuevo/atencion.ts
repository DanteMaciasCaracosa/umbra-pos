import { useEffect } from 'react'
import { useChatAttention } from '../context/ChatAttentionContext'
import { getChatInbox } from '../utils/adminApi'
import { alCambiarSesion } from '../utils/adminAuth'
import { guardarBandeja, leerBandeja, refrescarBandeja } from '../utils/chatInbox'

// El resumen de avisos del servidor no toma en cuenta «Atendido»; solo la lista de chats lo sabe. Aquí se juntan las dos cosas para que la
// marca desaparezca en todas las pantallas y no solo en la lista.
const marcados = new Map<number, number>()
alCambiarSesion(() => marcados.clear())
export const recuerdaAtendido = (conversacion: number, atendido: boolean) => { marcados.set(conversacion, atendido ? Date.now() : -1) }
/** La lista recién pedida ya trae lo último: deja de valer lo que recordaba este aparato. */
export const olvidaAtendidos = () => marcados.clear()
export const yaAtendido = (conversacion: number, desde: string | null | undefined): boolean => {
  const pidio = Date.parse(desde || '') || 0
  const aqui = marcados.get(conversacion)
  if (aqui !== undefined) return aqui >= pidio
  const x = leerBandeja()?.items.find((y) => y.conversationId === conversacion)
  return Boolean(x?.markedAttended && !x.attention.needsAttention && (Date.parse(x.lastIncomingAt || '') || 0) >= pidio)
}

/** Cuántas conversaciones piden atención y nadie ha marcado como atendidas. */
export const usePendientes = (): number => {
  const { enabled, summary, appointmentItems } = useChatAttention()
  const avisos = new Map([...(summary?.items || []), ...appointmentItems].map((x) => [x.conversationId, x.since]))
  const hay = avisos.size > 0
  useEffect(() => {
    if (!enabled || !hay) return
    const pide = () => {
      if (document.hidden) return
      getChatInbox(1).then((d) => guardarBandeja(refrescarBandeja(leerBandeja(), d))).catch(() => undefined)
    }
    const t = window.setInterval(pide, 90_000)
    return () => window.clearInterval(t)
  }, [enabled, hay])
  return [...avisos].filter(([id, desde]) => !yaAtendido(id, desde)).length
}
