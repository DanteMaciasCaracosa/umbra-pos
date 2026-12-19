// Canal efímero de cambios del chat. Nunca conserva cuerpos de Chatwoot.
const EVENT_TYPES = new Set([
  'message_created',
  'message_updated',
  'conversation_updated',
  'conversation_status_changed',
])

export function createChatEventBroker({ now = () => Date.now(), configured = false } = {}) {
  const listeners = new Set()

  return {
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Se requiere una función para suscribirse.')
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    publish(event) {
      if (!event || !EVENT_TYPES.has(event.type)) return false
      const conversationId = Number(event.conversationId)
      if (!Number.isSafeInteger(conversationId) || conversationId <= 0) return false

      const safeEvent = {
        type: event.type,
        conversationId,
        at: new Date(now()).toISOString(),
      }
      for (const listener of [...listeners]) {
        try {
          Promise.resolve(listener(safeEvent)).catch(() => undefined)
        } catch {
          // Una conexión SSE cerrada no debe impedir avisar a las demás.
        }
      }
      return true
    },

    get subscriberCount() {
      return listeners.size
    },

    get configured() {
      return configured
    },
  }
}
