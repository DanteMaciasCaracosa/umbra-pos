import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ChatAppointmentAttention, ChatAttentionSummary } from '../types'
import { getChatAppointmentAttention, getChatAttention } from '../utils/adminApi'
import { esAdmin, tienePermiso } from '../utils/adminAuth'
import { attentionForPhone } from '../utils/chat'

// Punto rojo del chat: el servidor revisa Chatwoot y dice qué clientes pidieron
// un asesor o reportaron un problema sin respuesta del equipo.
const POLL_MS = 20_000

interface ChatAttentionValue {
  enabled: boolean
  summary: ChatAttentionSummary | null
  count: number
  refresh: () => void
  attentionFor: (telefono: string | null | undefined) => ChatAttentionSummary['items'][number] | null
  appointmentItems: ChatAppointmentAttention[]
  refreshAppointments: () => void
  attentionForAppointment: (citaId: number) => ChatAppointmentAttention | null
}

const ChatAttentionContext = createContext<ChatAttentionValue>({
  enabled: false,
  summary: null,
  count: 0,
  refresh: () => undefined,
  attentionFor: () => null,
  appointmentItems: [],
  refreshAppointments: () => undefined,
  attentionForAppointment: () => null,
})

export const ChatAttentionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const enabled = tienePermiso('chat:leer')
  const admin = esAdmin()
  const appointmentsEnabled = tienePermiso('chat:leer')
  const [summary, setSummary] = useState<ChatAttentionSummary | null>(null)
  const [appointmentItems, setAppointmentItems] = useState<ChatAppointmentAttention[]>([])
  const [windowClock, setWindowClock] = useState(Date.now())
  const inFlight = useRef(false)
  const appointmentInFlight = useRef(false)

  const refresh = useCallback(() => {
    if (!enabled || !admin || inFlight.current) return
    inFlight.current = true
    getChatAttention()
      .then(setSummary)
      // Si Chatwoot no responde se conserva el último estado conocido.
      .catch(() => undefined)
      .finally(() => {
        inFlight.current = false
      })
  }, [admin, enabled])

  const refreshAppointments = useCallback(() => {
    if (!appointmentsEnabled || appointmentInFlight.current) return
    appointmentInFlight.current = true
    getChatAppointmentAttention()
      .then(setAppointmentItems)
      .catch(() => setAppointmentItems([]))
      .finally(() => {
        appointmentInFlight.current = false
      })
  }, [appointmentsEnabled])

  useEffect(() => {
    if (!appointmentsEnabled) return
    refreshAppointments()
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshAppointments()
    }, POLL_MS)
    const onVisible = () => {
      if (!document.hidden) refreshAppointments()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [appointmentsEnabled, refreshAppointments])

  useEffect(() => {
    if (!appointmentsEnabled || esAdmin()) return
    const nextClose = appointmentItems
      .map((item) => Date.parse(item.ventanaHasta || ''))
      .filter((end) => Number.isFinite(end) && end > Date.now())
      .sort((a, b) => a - b)[0]
    if (!nextClose) return
    const timer = window.setTimeout(
      () => setWindowClock(Date.now()),
      Math.max(0, nextClose - Date.now() + 1),
    )
    return () => window.clearTimeout(timer)
  }, [appointmentItems, appointmentsEnabled, windowClock])

  useEffect(() => {
    if (!enabled || !admin) return
    refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh()
    }, POLL_MS)
    const onVisible = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [admin, enabled, refresh])

  const value = useMemo<ChatAttentionValue>(() => ({
    enabled,
    summary,
    count: admin
      ? new Set([
        ...(summary?.items.map((item) => item.conversationId) || []),
        ...appointmentItems.map((item) => item.conversationId),
      ]).size
      : appointmentItems.length,
    refresh,
    attentionFor: (telefono) => attentionForPhone(summary, telefono),
    appointmentItems,
    refreshAppointments,
    attentionForAppointment: (citaId) => appointmentItems.find((item) => (
      item.citaId === citaId
      && (esAdmin() || Date.parse(item.ventanaHasta || '') > windowClock)
    )) || null,
  }), [enabled, admin, summary, refresh, appointmentItems, refreshAppointments, windowClock])

  return <ChatAttentionContext.Provider value={value}>{children}</ChatAttentionContext.Provider>
}

export const useChatAttention = () => useContext(ChatAttentionContext)
