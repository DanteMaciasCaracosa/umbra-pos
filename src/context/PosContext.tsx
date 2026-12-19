import React, { createContext, useContext, useState, useEffect } from 'react'
import { DailyRecord, Ticket, Expense } from '../types'
import { getLocalDateKey } from '../utils/formatting'
import { calculateTicketTotal } from '../utils/calculations'
import { clearAdminPin, getAdminPin, getRol } from '../utils/adminAuth'
import { corregirAsistencia as corregirAsistenciaApi, corregirVisita, deshacerVisita } from '../utils/adminApi'
import type { AttendanceCorrectionResult, VisitDeletionResult } from '../utils/adminApi'
import { restoreMissingRegisteredVisits } from '../utils/pos-state'
import { notificarCierreGerente, sanearDatosGerente } from '../utils/gerente'

interface PosContextType {
  isAuthenticated: boolean
  setIsAuthenticated: (auth: boolean) => void
  isStateReady: boolean
  navHidden: boolean
  setNavHidden: (hidden: boolean) => void
  currentDate: string
  records: Record<string, DailyRecord>
  syncError: string | null
  retrySync: () => void
  addRecord: (date: string, record: DailyRecord) => void
  getRecord: (date: string) => DailyRecord | undefined
  addTicket: (date: string, ticket: Ticket, applyBarberSelectionToDay?: boolean) => Promise<Ticket>
  updateTicket: (date: string, ticketId: string, ticket: Ticket, applyBarberSelectionToDay?: boolean) => Promise<void>
  deleteTicket: (date: string, ticketId: string, confirmAfterTwoHours?: boolean) => Promise<VisitDeletionResult>
  correctAttendance: (
    appointmentId: number,
    status: 'finalizada' | 'inasistencia',
    reason: string,
    ticket?: Ticket,
    applyBarberSelectionToDay?: boolean,
  ) => Promise<AttendanceCorrectionResult>
  addExpense: (date: string, expense: Expense) => void
  updateExpense: (date: string, expenseId: string, expense: Expense) => void
  deleteExpense: (date: string, expenseId: string) => void
  closeDay: (date: string, closingCash: number) => void
  reopenDay: (date: string) => void
  updateClosingCash: (date: string, closingCash: number) => void
  getOrCreateRecord: (date: string) => DailyRecord
}

const PosContext = createContext<PosContextType | undefined>(undefined)

const getDateKey = (): string => {
  return getLocalDateKey()
}

const createEmptyRecord = (date: string): DailyRecord => ({
  date,
  tickets: [],
  expenses: [],
  isClosed: false,
})

const roundMoney = (value: number) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [navHidden, setNavHidden] = useState(false)
  const [currentDate, setCurrentDate] = useState(getDateKey())
  const [records, setRecords] = useState<Record<string, DailyRecord>>({})
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncRetryKey, setSyncRetryKey] = useState(0)
  const [resetEpoch, setResetEpoch] = useState(0)
  // Evita guardar en el servidor antes de haber cargado el estado inicial
  const [loaded, setLoaded] = useState(false)
  const [isStateReady, setIsStateReady] = useState(false)
  // Solo permitimos GUARDAR en el servidor si la carga inicial fue exitosa.
  // Si el servidor no respondió, NO sobreescribimos (protege los datos existentes).
  const [canSave, setCanSave] = useState(false)

  // La selección predeterminada de barberos pertenece a una fecha concreta.
  // Al cambiar el día mientras Caja permanece abierta, se carga el nuevo registro
  // (sin la configuración del día anterior).
  useEffect(() => {
    const timer = setInterval(() => {
      const today = getDateKey()
      setCurrentDate((previous) => previous === today ? previous : today)
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  // La información contable se carga únicamente después de verificar el PIN.
  useEffect(() => {
    if (!isAuthenticated) {
      setCanSave(false)
      setLoaded(false)
      setIsStateReady(false)
      return
    }
    const pin = getAdminPin()
    if (!pin) {
      setIsAuthenticated(false)
      return
    }
    const role = getRol() === 'gerente' ? 'gerente' : 'admin'
    if (role === 'gerente') {
      for (const key of ['pos_records_gerente', 'pos_pending_sync_gerente']) {
        try {
          const raw = localStorage.getItem(key)
          if (!raw) continue
          const parsed = JSON.parse(raw) as Record<string, unknown>
          if (key === 'pos_pending_sync_gerente' && parsed.records) {
            parsed.records = sanearDatosGerente(parsed.records)
          }
          const safe = key === 'pos_records_gerente'
            ? sanearDatosGerente(parsed)
            : parsed
          localStorage.setItem(key, JSON.stringify(safe))
        } catch {
          // Una caché inválida no debe frenar el acceso ni imprimirse en logs.
        }
      }
    }
    let cancelled = false
    setLoaded(false)
    setIsStateReady(false)
    fetch('/api/state', { headers: { 'x-umbra-pin': pin } })
      .then(async (response) => {
        const body = await response.json().catch(() => ({})) as {
          error?: string
          error_code?: string
          abre_a?: string
          cierra_a?: string
          reabre_en?: string | null
          servidor_ahora?: string
        }
        if (!response.ok) {
          if (body.error_code === 'fuera_de_horario') notificarCierreGerente(body)
          throw new Error(body.error || String(response.status))
        }
        return {
          data: body,
          resetEpoch: Number(response.headers.get('x-pos-reset-epoch') || 0),
        }
      })
      .then(({data: serverData, resetEpoch: serverResetEpoch}) => {
        if (cancelled) return
        const cacheKey = `pos_records_${role}`
        const cacheEpochKey = `pos_records_epoch_${role}`
        const pendingKey = `pos_pending_sync_${role}`
        setResetEpoch(serverResetEpoch)
        let pendingRecords: Record<string, DailyRecord> | null = null
        let hasPendingPayload = false
        try {
          const pending = localStorage.getItem(pendingKey)
            const parsed = pending ? JSON.parse(pending) : null
            if (parsed?.records && typeof parsed.records === 'object' && !Array.isArray(parsed.records)) {
              hasPendingPayload = true
              if (Number(parsed.resetEpoch ?? 0) === serverResetEpoch) {
                pendingRecords = (role === 'gerente'
                  ? sanearDatosGerente(parsed.records)
                  : parsed.records) as Record<string, DailyRecord>
              }
          }
        } catch {
          pendingRecords = null
        }
        if (hasPendingPayload && !pendingRecords) {
          localStorage.removeItem(pendingKey)
          localStorage.removeItem(cacheKey)
          localStorage.removeItem(cacheEpochKey)
        }
      const data =
        serverData && typeof serverData === 'object' && !Array.isArray(serverData)
          ? (serverData as Record<string, DailyRecord>)
          : {}
      if (pendingRecords) {
        const recovered = restoreMissingRegisteredVisits(pendingRecords, data)
        setRecords(recovered.records)
        setSyncError(recovered.restoredVisits
          ? `Recuperé ${recovered.restoredVisits} visita(s) con registro de auditoría y conservé tus cambios locales.`
          : 'Hay cambios pendientes de guardar.')
        } else if (Object.keys(data).length > 0) {
          setRecords(data)
          setSyncError(null)
          localStorage.removeItem('pos_records')
          if (getRol() === 'gerente') localStorage.removeItem('pos_records_admin')
        } else if (getRol() === 'admin'
          && Number(localStorage.getItem(cacheEpochKey) || 0) === serverResetEpoch) {
          // Migración única: los datos locales solo se suben tras autenticar a admin.
          let legacy: Record<string, DailyRecord> = {}
          try {
            const cached = localStorage.getItem('pos_records_admin') || localStorage.getItem('pos_records')
            const parsed = cached ? JSON.parse(cached) : {}
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) legacy = parsed
          } catch {
            legacy = {}
          }
          setRecords(legacy)
          setSyncError(null)
          localStorage.removeItem('pos_records')
        } else {
          setRecords({})
          setSyncError(null)
        }
        // Una respuesta autenticada habilita la persistencia.
        setCanSave(true)
      })
      .catch(() => {
        if (!cancelled) {
          clearAdminPin()
          setCanSave(false)
          setIsAuthenticated(false)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoaded(true)
          setIsStateReady(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, setIsAuthenticated])

  // Mantiene una copia pendiente hasta que el servidor confirme el guardado.
  useEffect(() => {
    if (!canSave || !isAuthenticated || !isStateReady) return
    const role = getRol() === 'gerente' ? 'gerente' : 'admin'
    const cacheKey = role === 'admin' ? 'pos_records_admin' : 'pos_records_gerente'
    const cacheEpochKey = `pos_records_epoch_${role}`
    const pendingKey = `pos_pending_sync_${role}`
    const revision = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const recordsToSync = role === 'gerente' ? sanearDatosGerente(records) : records
    let pendingStored = false
    try {
      const snapshot = JSON.stringify(recordsToSync)
      localStorage.setItem(cacheKey, snapshot)
      localStorage.setItem(cacheEpochKey, String(resetEpoch))
      localStorage.setItem(pendingKey, JSON.stringify({revision, resetEpoch, records: recordsToSync}))
      pendingStored = true
    } catch {
      setSyncError('No se pudieron guardar localmente los cambios.')
    }

    const controller = new AbortController()
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let attempts = 0
    const sync = async () => {
      const pin = getAdminPin()
      if (!pin) {
        setSyncError('La sesión terminó antes de guardar los cambios.')
        return
      }
      try {
        const response = await fetch('/api/state', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'x-umbra-pin': pin,
            'x-pos-reset-epoch': String(resetEpoch),
          },
          body: JSON.stringify(recordsToSync),
          signal: controller.signal,
        })
        const result = await response.json().catch(() => ({})) as {
          error?: string
          code?: string
          error_code?: string
          abre_a?: string
          cierra_a?: string
          reabre_en?: string | null
          servidor_ahora?: string
        }
        if (!response.ok) {
          if (result.error_code === 'fuera_de_horario') notificarCierreGerente(result)
          const failure = new Error(result.error || 'No se pudieron guardar los cambios.') as Error & {status?: number; code?: string}
          failure.status = response.status
          failure.code = result.code
          throw failure
        }

        if (cancelled) return
        let currentRevision: string | undefined
        try {
          const pending = JSON.parse(localStorage.getItem(pendingKey) || 'null') as {revision?: string} | null
          currentRevision = pending?.revision
        } catch {
          currentRevision = undefined
        }
        if (!pendingStored || currentRevision === revision) {
          localStorage.removeItem(pendingKey)
          setSyncError(null)
        }
      } catch (cause) {
        if (cancelled || (cause instanceof Error && cause.name === 'AbortError')) return
        const failure = cause as Error & {status?: number; code?: string}
        if (failure.code === 'STATE_RESET') {
          localStorage.removeItem(pendingKey)
          localStorage.removeItem(cacheKey)
          localStorage.removeItem(cacheEpochKey)
          window.location.reload()
          return
        }
        const status = failure.status
        if (status === 409 && failure.message.includes('Deshaz la visita desde Historial')) {
          try {
            const pin = getAdminPin()
            if (pin) {
              const response = await fetch('/api/state', {
                headers: {'x-umbra-pin': pin},
                signal: controller.signal,
              })
              if (response.ok) {
                const serverRecords = await response.json() as Record<string, DailyRecord>
                const recovered = restoreMissingRegisteredVisits(records, serverRecords)
                if (recovered.restoredVisits > 0) {
                  setRecords(recovered.records)
                  setSyncError(`Recuperé ${recovered.restoredVisits} visita(s) con registro de auditoría y conservé tus cambios locales.`)
                  return
                }
              } else {
                const details = await response.json().catch(() => ({})) as {
                  error_code?: string
                  abre_a?: string
                  cierra_a?: string
                  reabre_en?: string | null
                  servidor_ahora?: string
                }
                if (details.error_code === 'fuera_de_horario') notificarCierreGerente(details)
              }
            }
          } catch (recoveryError) {
            if (recoveryError instanceof Error && recoveryError.name === 'AbortError') return
          }
        }
        const detail = failure.message?.trim()
        setSyncError(status
          ? `No se pudieron guardar los cambios (HTTP ${status}). ${detail || 'Revisa la conexión e inténtalo de nuevo.'}`
          : `No se pudieron guardar los cambios. ${detail || 'Revisa la conexión e inténtalo de nuevo.'}`)
        if (status === undefined || status >= 500) {
          const delay = Math.min(30000, 2000 * (2 ** Math.min(attempts, 4)))
          attempts += 1
          retryTimer = setTimeout(() => { void sync() }, delay)
        }
      }
    }

    const timer = setTimeout(() => { void sync() }, 500)
    const onOnline = () => setSyncRetryKey((current) => current + 1)
    window.addEventListener('online', onOnline)
    return () => {
      cancelled = true
      controller.abort()
      clearTimeout(timer)
      if (retryTimer) clearTimeout(retryTimer)
      window.removeEventListener('online', onOnline)
    }
  }, [records, canSave, isAuthenticated, isStateReady, syncRetryKey, resetEpoch])

  // Cierre automático: al cargar, cierra los días anteriores que sigan abiertos.
  // (Las fechas son YYYY-MM-DD, así que comparar como texto = comparar cronológicamente.)
  useEffect(() => {
    if (!loaded) return
    setRecords((prev) => {
      let changed = false
      const updated: Record<string, DailyRecord> = {}
      for (const [date, rec] of Object.entries(prev)) {
        if (date < currentDate && !rec.isClosed) {
          updated[date] = { ...rec, isClosed: true }
          changed = true
        } else {
          updated[date] = rec
        }
      }
      return changed ? updated : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  const getOrCreateRecord = (date: string): DailyRecord => {
    if (!records[date]) {
      const newRecord = createEmptyRecord(date)
      setRecords((prev) => ({ ...prev, [date]: newRecord }))
      return newRecord
    }
    return records[date]
  }

  const addRecord = (date: string, record: DailyRecord) => {
    setRecords((prev) => ({ ...prev, [date]: record }))
  }

  const getRecord = (date: string) => records[date]

  const addTicket = async (date: string, ticket: Ticket, applyBarberSelectionToDay = false): Promise<Ticket> => {
    const pin = getAdminPin()
    if (!pin) throw new Error('La sesión expiró. Vuelve a ingresar tu PIN.')
    const response = await fetch('/api/admin/visitas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-umbra-pin': pin },
      body: JSON.stringify({ date, ticket, applyBarberSelectionToDay }),
    })
    const result = await response.json().catch(() => ({})) as {
      ticket?: Ticket
      error?: string
      error_code?: string
      abre_a?: string
      cierra_a?: string
      reabre_en?: string | null
      servidor_ahora?: string
      alreadyRegistered?: boolean
      barberSelectionDefault?: Ticket['participatingBarbers']
    }
    if (!response.ok || !result.ticket) {
      if (result.error_code === 'fuera_de_horario') notificarCierreGerente(result)
      throw new Error(result.error || 'No se pudo guardar la visita en la base de datos.')
    }

    const savedTicket = result.ticket
    setRecords((previous) => {
      const record = previous[date] || createEmptyRecord(date)
      const tickets = Array.isArray(record.tickets) ? record.tickets : []
      const existingIndex = tickets.findIndex((item) => (
        item.id === savedTicket.id || Boolean(savedTicket.appointmentId && item.appointmentId === savedTicket.appointmentId)
      ))
      const updatedTickets = existingIndex < 0
        ? [...tickets, savedTicket]
        : tickets.map((item, index) => index === existingIndex ? savedTicket : item)
      const closingUpdate = record.isClosed && record.closingCash !== undefined
        ? {discrepancy: roundMoney(Number(record.closingCash) - updatedTickets.reduce(
          (sum, ticket) => sum + calculateTicketTotal(ticket, date), 0
        ))}
        : {}
      return { ...previous, [date]: {
        ...record,
        tickets: updatedTickets,
        ...(Array.isArray(result.barberSelectionDefault)
          ? {barberSelectionDefault: result.barberSelectionDefault} : {}),
        ...closingUpdate,
      } }
    })
    return savedTicket
  }

  const updateTicket = async (
    date: string,
    ticketId: string,
    updatedTicket: Ticket,
    applyBarberSelectionToDay = false,
  ) => {
    const result = await corregirVisita(ticketId, updatedTicket, applyBarberSelectionToDay)
    setRecords((previous) => {
      const record = previous[date]
      if (!record) return previous
      const tickets = record.tickets.map((ticket) => ticket.id === ticketId ? result.ticket : ticket)
      const closingUpdate = record.isClosed && record.closingCash !== undefined
        ? {discrepancy: roundMoney(Number(record.closingCash) - tickets.reduce(
          (sum, ticket) => sum + calculateTicketTotal(ticket, date), 0
        ))}
        : {}
      return { ...previous, [date]: {
        ...record,
        tickets,
        ...(Array.isArray(result.barberSelectionDefault)
          ? {barberSelectionDefault: result.barberSelectionDefault} : {}),
        ...closingUpdate,
      } }
    })
  }

  const deleteTicket = async (date: string, ticketId: string, confirmAfterTwoHours = false) => {
    const result = await deshacerVisita(ticketId, confirmAfterTwoHours)
    setRecords((previous) => Object.fromEntries(Object.entries(previous).map(([date, record]) => [date, {
      ...record,
      tickets: record.tickets.filter((ticket) => ticket.id !== ticketId),
      ...(record.isClosed && record.closingCash !== undefined
        ? {discrepancy: roundMoney(Number(record.closingCash) - record.tickets
          .filter((ticket) => ticket.id !== ticketId)
          .reduce((sum, ticket) => sum + calculateTicketTotal(ticket, date), 0))}
        : {}),
    }])))
    return result
  }

  const correctAttendance = async (
    appointmentId: number,
    status: 'finalizada' | 'inasistencia',
    reason: string,
    ticket?: Ticket,
    applyBarberSelectionToDay = false,
  ) => {
    const result = await corregirAsistenciaApi(
      appointmentId, status, reason, ticket, applyBarberSelectionToDay
    )
    if (!result.changed && !result.ticket && !result.ticketVoidedId) return result
    setRecords((previous) => {
      let next = {...previous}
      if (result.ticketVoidedId) {
        next = Object.fromEntries(Object.entries(next).map(([date, record]) => {
          const previousTickets = Array.isArray(record.tickets) ? record.tickets : []
          const tickets = previousTickets
            .filter((item) => String(item.id) !== String(result.ticketVoidedId))
          if (tickets.length === previousTickets.length) return [date, record]
          return [date, {
            ...record,
            tickets,
            ...(record.isClosed && record.closingCash !== undefined
              ? {discrepancy: roundMoney(Number(record.closingCash) - tickets.reduce(
                (sum, item) => sum + calculateTicketTotal(item, date), 0
              ))}
              : {}),
          }]
        }))
      }
      if (result.ticket) {
        const date = result.ticket.date
        const record = next[date] || createEmptyRecord(date)
        const tickets = Array.isArray(record.tickets) ? record.tickets : []
        const existingIndex = tickets.findIndex((item) => (
          String(item.id) === String(result.ticket?.id)
          || Boolean(result.ticket?.appointmentId && item.appointmentId === result.ticket.appointmentId)
        ))
        const updatedTickets = existingIndex < 0
          ? [...tickets, result.ticket]
          : tickets.map((item, index) => index === existingIndex ? result.ticket as Ticket : item)
        next = {
          ...next,
          [date]: {
            ...record,
            tickets: updatedTickets,
            ...(Array.isArray(result.barberSelectionDefault)
              ? {barberSelectionDefault: result.barberSelectionDefault} : {}),
            ...(record.isClosed && record.closingCash !== undefined
              ? {discrepancy: roundMoney(Number(record.closingCash) - updatedTickets.reduce(
                (sum, item) => sum + calculateTicketTotal(item, date), 0
              ))}
              : {}),
          },
        }
      }
      return next
    })
    return result
  }

  const addExpense = (date: string, expense: Expense) => {
    setRecords((previous) => {
      const record = previous[date] || createEmptyRecord(date)
      const expenses = Array.isArray(record.expenses) ? record.expenses : []
      return {...previous, [date]: {...record, expenses: [...expenses, expense]}}
    })
  }

  const updateExpense = (date: string, expenseId: string, updatedExpense: Expense) => {
    setRecords((previous) => {
      const record = previous[date]
      if (!record) return previous
      const normalizedExpense = {...updatedExpense, id: expenseId, date, amount: roundMoney(Number(updatedExpense.amount || 0))}
      const expenses = (Array.isArray(record.expenses) ? record.expenses : []).map((expense) =>
        expense.id === expenseId ? normalizedExpense : expense)
      return {...previous, [date]: {...record, expenses}}
    })
  }

  const deleteExpense = (date: string, expenseId: string) => {
    setRecords((previous) => {
      const record = previous[date]
      if (!record) return previous
      const expenses = (Array.isArray(record.expenses) ? record.expenses : []).filter((item) => item.id !== expenseId)
      return {...previous, [date]: {...record, expenses}}
    })
  }

  const closeDay = (date: string, closingCash: number) => {
    setRecords((previous) => {
      const record = previous[date] || createEmptyRecord(date)
      const totalSales = (Array.isArray(record.tickets) ? record.tickets : [])
        .reduce((sum, ticket) => sum + calculateTicketTotal(ticket, date), 0)
      const normalizedCash = roundMoney(Number(closingCash || 0))
      return {...previous, [date]: {...record, closingCash: normalizedCash,
        discrepancy: roundMoney(normalizedCash - totalSales), isClosed: true}}
    })
  }

  const reopenDay = (date: string) => {
    setRecords((previous) => {
      const record = previous[date]
      if (!record) return previous
      return {...previous, [date]: {...record, isClosed: false, closingCash: undefined, discrepancy: undefined}}
    })
  }

  const updateClosingCash = (date: string, closingCash: number) => {
    closeDay(date, closingCash)
  }

  return (
    <PosContext.Provider
      value={{
        isAuthenticated,
        setIsAuthenticated,
        isStateReady,
        navHidden,
        setNavHidden,
        currentDate,
        records,
        syncError,
        retrySync: () => setSyncRetryKey((current) => current + 1),
        addRecord,
        getRecord,
        addTicket,
        updateTicket,
        deleteTicket,
        correctAttendance,
        addExpense,
        updateExpense,
        deleteExpense,
        closeDay,
        updateClosingCash,
        reopenDay,
        getOrCreateRecord,
      }}
    >
      {children}
    </PosContext.Provider>
  )
}

export const usePos = () => {
  const context = useContext(PosContext)
  if (!context) {
    throw new Error('usePos must be used within PosProvider')
  }
  return context
}
