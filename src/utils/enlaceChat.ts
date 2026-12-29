import type { ChatInboxItem } from '../types'
import { getChatInbox } from './adminApi'

// El botón del correo «pide un asesor» abre el POS con ?chat=<número de conversación>. Solo lleva ese número, nunca un teléfono ni un nombre;
// el chat se abre después de escribir el PIN, con los permisos de quien entró.
export const leerEnlaceChat = (busqueda: string): number | null => {
  const valor = new URLSearchParams(busqueda).get('chat') || ''
  return /^[1-9]\d{0,11}$/.test(valor) ? Number(valor) : null
}

// Quien acaba de escribir está en la primera página; se revisan unas más por si el correo se abre días después.
const PAGINAS = 8

export const buscarConversacion = async (
  conversationId: number,
  cargar: typeof getChatInbox = getChatInbox,
): Promise<ChatInboxItem | null> => {
  for (let page = 1; page <= PAGINAS; page += 1) {
    const { items, hasMore } = await cargar(page, { fresco: page === 1 })
    const chat = items.find((item) => item.conversationId === conversationId)
    if (chat) return chat
    if (!hasMore) return null
  }
  return null
}
