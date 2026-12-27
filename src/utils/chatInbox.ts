import type { ChatInboxFilter, ChatInboxItem } from '../types'
import { getChatInbox } from './adminApi'
import { alCambiarSesion, esAdmin, getAdminPin } from './adminAuth'

// Lo último que se vio de la bandeja. Al volver a Chats aparece al instante y se actualiza por detrás, como en las apps de mensajes.
// Vive solo en la memoria de la página (trae nombres, teléfonos y mensajes de clientes) y se borra al cerrar sesión. El gerente no la
// usa: sus chats dejan de verse en cuanto termina la ventana de la cita.
export interface BandejaChat {
  items: ChatInboxItem[]
  page: number
  hasMore: boolean
}

const VIGENCIA_MS = 30 * 60_000
let memoria: { bandeja: BandejaChat; en: number } | null = null
let posicion = 0

alCambiarSesion(() => {
  memoria = null
  posicion = 0
})

export const leerBandeja = (ahora = Date.now()): BandejaChat | null =>
  esAdmin() && getAdminPin() && memoria && ahora - memoria.en < VIGENCIA_MS ? memoria.bandeja : null

const POR_PAGINA = 25

// Al regresar de una conversación se conserva todo lo cargado; al entrar de nuevo a Chats se empieza por la primera página.
export const bandejaInicial = (): BandejaChat | null => {
  const bandeja = leerBandeja()
  if (!bandeja || posicion || bandeja.page <= 1) return bandeja
  return { items: bandeja.items.slice(0, POR_PAGINA), page: 1, hasMore: true }
}

export const guardarBandeja = (bandeja: BandejaChat, ahora = Date.now()) => {
  if (esAdmin() && getAdminPin()) memoria = { bandeja, en: ahora }
}

const porActividad = (a: ChatInboxItem, b: ChatInboxItem) =>
  (Date.parse(b.lastActivityAt || '') || 0) - (Date.parse(a.lastActivityAt || '') || 0)

export const unirConversaciones = (previas: ChatInboxItem[], nuevas: ChatInboxItem[]): ChatInboxItem[] => {
  const porId = new Map(previas.map((item) => [item.conversationId, item]))
  for (const item of nuevas) porId.set(item.conversationId, item)
  return [...porId.values()].sort(porActividad)
}

// Al refrescar solo se pide la primera página: lo que ya se cargó más abajo se conserva.
export const refrescarBandeja = (previa: BandejaChat | null, primera: BandejaChat): BandejaChat => (
  previa && previa.page > 1
    ? { items: unirConversaciones(previa.items, primera.items), page: previa.page, hasMore: previa.hasMore }
    : { items: primera.items, page: primera.page, hasMore: primera.hasMore }
)

export const agregarPagina = (previa: BandejaChat | null, siguiente: BandejaChat): BandejaChat => ({
  items: unirConversaciones(previa?.items || [], siguiente.items),
  page: siguiente.page,
  hasMore: siguiente.hasMore,
})

export const coincideConFiltro = (item: ChatInboxItem, filtro: ChatInboxFilter): boolean => {
  if (filtro === 'sin-leer') return item.unread
  if (filtro === 'por-atender') return item.attention.needsAttention
  if (filtro === 'atendidas') return item.attended
  return true
}

// El servidor la marca como leída al abrirla; aquí se refleja de una vez para que no parpadee «Sin leer» al regresar.
export const recordarApertura = (conversationId: number, desplazamiento: number) => {
  posicion = desplazamiento
  if (!memoria) return
  const items = memoria.bandeja.items.map((item) => (
    item.conversationId === conversationId ? { ...item, unread: false } : item
  ))
  memoria = { ...memoria, bandeja: { ...memoria.bandeja, items } }
}

export const tomarPosicion = (): number => {
  const valor = posicion
  posicion = 0
  return valor
}

// Se llama al abrir Clientes, antes de tocar Chats.
export const precargarBandeja = async () => {
  const sesion = getAdminPin()
  if (!esAdmin() || !sesion || leerBandeja()) return
  try {
    const { items, page, hasMore } = await getChatInbox(1)
    if (getAdminPin() === sesion && !leerBandeja()) guardarBandeja({ items, page, hasMore })
  } catch {
    // Chats lo vuelve a pedir y ahí sí muestra el error.
  }
}
