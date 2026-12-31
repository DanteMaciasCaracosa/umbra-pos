import { createContext } from 'react'
import type { ChatInboxItem } from '../types'
import { getChatInbox } from '../utils/adminApi'
import { alCambiarSesion } from '../utils/adminAuth'
import { leerBandeja } from '../utils/chatInbox'
import { useDatos } from './base'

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

/** Los chats que piden atención, sin importar qué tan abajo estén en la lista. El menú, el punto rojo y la lista salen de aquí. */
export const Piden = createContext<ChatInboxItem[]>([])
export const usePiden = (hayChat: boolean): ChatInboxItem[] => {
  const { datos } = useDatos('atencion', async () => (hayChat ? (await getChatInbox(1, { filter: 'por-atender' })).items : []), 15_000)
  return (datos || []).filter((x) => !yaAtendido(x.conversationId, x.attention.since))
}
