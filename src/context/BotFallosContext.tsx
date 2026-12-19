import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { BotFallosResumen } from '../types'
import { getBotFallosResumen } from '../utils/adminApi'
import { tienePermiso } from '../utils/adminAuth'

// Resumen de los fallos del bot (solo administrador). Se consulta cada 15 s
// mientras la pestaña esté visible y alimenta el punto rojo de la navegación.
const POLL_MS = 15_000

interface BotFallosValue {
  enabled: boolean
  summary: BotFallosResumen | null
  attention: boolean
  count: number
  refresh: () => void
}

const BotFallosContext = createContext<BotFallosValue>({
  enabled: false,
  summary: null,
  attention: false,
  count: 0,
  refresh: () => undefined,
})

export const BotFallosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const enabled = tienePermiso('bot-fallos:ver')
  const [summary, setSummary] = useState<BotFallosResumen | null>(null)
  const inFlight = useRef(false)

  const refresh = useCallback(() => {
    if (!enabled || inFlight.current) return
    inFlight.current = true
    getBotFallosResumen()
      .then(setSummary)
      // Si la consulta falla se conserva el último resumen conocido.
      .catch(() => undefined)
      .finally(() => {
        inFlight.current = false
      })
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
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
  }, [enabled, refresh])

  const value = useMemo<BotFallosValue>(() => ({
    enabled,
    summary,
    attention: Boolean(summary?.attention),
    count: summary?.requierenAtencion || 0,
    refresh,
  }), [enabled, summary, refresh])

  return <BotFallosContext.Provider value={value}>{children}</BotFallosContext.Provider>
}

export const useBotFallos = () => useContext(BotFallosContext)
