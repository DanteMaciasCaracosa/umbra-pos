import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Barbero, DailyRecord, Ticket, Expense, RetardoBarbero } from '../types'
import { getMexicoDateKey } from '../utils/formatting'
import { clearAdminPin, getAdminPin, getRol } from '../utils/adminAuth'
import { corregirAsistencia as corregirAsistenciaApi, corregirVisita, deshacerVisita } from '../utils/adminApi'
import type { AttendanceCorrectionResult, VisitDeletionResult } from '../utils/adminApi'
import { CajaSync, ErrorCaja } from '../utils/cajaSync'
import type { EstadoCaja } from '../utils/cajaSync'
import { notificarCierreGerente } from '../utils/gerente'
import { useActualizacionAutomatica } from '../utils/useActualizacionAutomatica'

interface PosContextType {
  isAuthenticated: boolean
  setIsAuthenticated: (auth: boolean) => void
  isStateReady: boolean
  navHidden: boolean
  setNavHidden: (hidden: boolean) => void
  currentDate: string
  records: Record<string, DailyRecord>
  /** null mientras no se han podido leer. */
  retardos: RetardoBarbero[] | null
  /** Los barberos guardados en el servidor, con los que ya no trabajan. */
  equipo: Barbero[] | null
  /** Cambia cuando cambia cualquier número de la caja, aquí o en otro dispositivo. */
  versionCaja: string
  syncError: string | null
  retrySync: () => void
  refrescarCaja: () => Promise<void>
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
  addExpense: (date: string, expense: Expense) => Promise<void>
  updateExpense: (date: string, expenseId: string, expense: Expense) => Promise<void>
  deleteExpense: (date: string, expenseId: string) => Promise<void>
  /** Sin monto, se toma como contado lo vendido según el servidor. */
  closeDay: (date: string, closingCash: number | null) => Promise<void>
  reopenDay: (date: string) => Promise<void>
  acomodarLimpieza: (date: string, acomodar: boolean) => Promise<void>
  getOrCreateRecord: (date: string) => DailyRecord
}

const PosContext = createContext<PosContextType | undefined>(undefined)

const createEmptyRecord = (date: string): DailyRecord => ({
  date,
  tickets: [],
  expenses: [],
  isClosed: false,
})

const ESPERA_MAXIMA_MS = 25_000

const pedir = async (ruta: string, metodo: string, cuerpo: unknown, epoch: number) => {
  const pin = getAdminPin()
  if (!pin) throw new ErrorCaja('La sesión expiró. Vuelve a ingresar tu PIN.', 401)
  const control = new AbortController()
  const limite = setTimeout(() => control.abort(), ESPERA_MAXIMA_MS)
  let response: Response
  let datos: Record<string, unknown>
  try {
    response = await fetch(ruta, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-umbra-pin': pin, 'x-pos-reset-epoch': String(epoch) },
      body: JSON.stringify(cuerpo),
      signal: control.signal,
    })
    datos = await response.json().catch(() => ({})) as Record<string, unknown>
  } catch {
    throw new ErrorCaja('No hay conexión con el servidor. No se confirmó; vuelve a tocar Guardar: no se va a duplicar.')
  } finally {
    clearTimeout(limite)
  }
  if (!response.ok) {
    if (datos.error_code === 'fuera_de_horario') notificarCierreGerente(datos)
    throw new ErrorCaja(String(datos.error || 'No se pudo guardar. Inténtalo de nuevo.'), response.status, datos.code as string | undefined, datos)
  }
  return datos
}

const CLAVES_ANTERIORES = ['pos_records', 'pos_records_admin', 'pos_records_gerente', 'pos_records_epoch_admin',
  'pos_records_epoch_gerente', 'pos_pending_sync_admin', 'pos_pending_sync_gerente']

// La versión anterior guardaba en el aparato lo que no alcanzaba a mandar. Se entrega una sola vez y se borra.
const entregarPendienteAnterior = async () => {
  const clave = `pos_pending_sync_${getRol() === 'gerente' ? 'gerente' : 'admin'}`
  try {
    const pendiente = JSON.parse(localStorage.getItem(clave) || 'null') as { records?: unknown; resetEpoch?: number } | null
    if (pendiente?.records) {
      await pedir('/api/state', 'PUT', pendiente.records, Number(pendiente.resetEpoch ?? 0)).catch((cause) => {
        if (!(cause instanceof ErrorCaja) || cause.code !== 'STATE_RESET') throw cause
      })
    }
    CLAVES_ANTERIORES.forEach((item) => localStorage.removeItem(item))
  } catch {
    // Se conserva para volver a intentarlo en la siguiente entrada.
  }
}

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [navHidden, setNavHidden] = useState(false)
  const [isStateReady, setIsStateReady] = useState(false)
  const [estado, setEstado] = useState<EstadoCaja | null>(null)
  const caja = useRef<CajaSync | null>(null)

  // La información contable se carga únicamente después de verificar el PIN.
  useEffect(() => {
    setIsStateReady(false)
    setEstado(null)
    if (!isAuthenticated) {
      caja.current = null
      return
    }
    let cancelled = false
    const sync = new CajaSync(
      (ruta, metodo, cuerpo, epoch) => pedir(`/api/admin${ruta}`, metodo, cuerpo, epoch),
      (nuevo) => { if (!cancelled) setEstado(nuevo) },
    )
    caja.current = sync
    entregarPendienteAnterior()
      .then(() => sync.refrescar())
      .then(() => { if (!cancelled) setIsStateReady(true) })
      .catch(() => {
        if (cancelled) return
        clearAdminPin()
        setIsAuthenticated(false)
      })
    return () => { cancelled = true }
  }, [isAuthenticated])

  const refrescarCaja = useCallback(async () => {
    if (caja.current && getAdminPin()) await caja.current.refrescar()
  }, [])
  // Lo que se registra en otro celular aparece solo, sin volver a entrar.
  useActualizacionAutomatica(async () => { if (isStateReady) await refrescarCaja() })
  useEffect(() => {
    const alVolver = () => { void refrescarCaja().catch(() => undefined) }
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [refrescarCaja])

  const records = useMemo(() => estado?.records || {}, [estado?.records])
  const currentDate = estado?.hoy || getMexicoDateKey(new Date())
  const vacio = useMemo(() => createEmptyRecord(currentDate), [currentDate])

  const sesion = () => {
    if (!caja.current || !getAdminPin()) throw new Error('La sesión expiró. Vuelve a ingresar tu PIN.')
    return caja.current
  }

  const getOrCreateRecord = (date: string): DailyRecord => (
    records[date] || (date === currentDate ? vacio : createEmptyRecord(date))
  )
  const getRecord = (date: string) => records[date]

  const addTicket = async (date: string, ticket: Ticket, applyBarberSelectionToDay = false): Promise<Ticket> => {
    const sync = sesion()
    const result = await sync.guardar(() => (
      pedir('/api/admin/visitas', 'POST', { date, ticket, applyBarberSelectionToDay }, sync.estado.epoch)
    ))
    if (!result.ticket) throw new Error('No se pudo guardar la visita en la base de datos.')
    return result.ticket as Ticket
  }

  const updateTicket = async (
    _date: string,
    ticketId: string,
    updatedTicket: Ticket,
    applyBarberSelectionToDay = false,
  ) => {
    await sesion().guardar(() => corregirVisita(ticketId, updatedTicket, applyBarberSelectionToDay))
  }

  const deleteTicket = (_date: string, ticketId: string, confirmAfterTwoHours = false) => (
    sesion().guardar(() => deshacerVisita(ticketId, confirmAfterTwoHours))
  )

  const correctAttendance = (
    appointmentId: number,
    status: 'finalizada' | 'inasistencia',
    reason: string,
    ticket?: Ticket,
    applyBarberSelectionToDay = false,
  ) => sesion().guardar(() => corregirAsistenciaApi(appointmentId, status, reason, ticket, applyBarberSelectionToDay))

  const addExpense = async (date: string, expense: Expense) => { await sesion().agregarGasto(date, expense) }
  const updateExpense = async (date: string, expenseId: string, expense: Expense) => {
    await sesion().corregirGasto(date, expenseId, expense)
  }
  const deleteExpense = async (date: string, expenseId: string) => { await sesion().eliminarGasto(date, expenseId) }
  const closeDay = async (date: string, closingCash: number | null) => { await sesion().cerrarDia(date, closingCash) }
  const reopenDay = async (date: string) => { await sesion().reabrirDia(date) }
  const acomodarLimpieza = async (date: string, acomodar: boolean) => { await sesion().acomodarLimpieza(date, acomodar) }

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
        retardos: estado?.retardos ?? null,
        equipo: estado?.equipo ?? null,
        versionCaja: estado?.version || '',
        syncError: estado?.error ?? null,
        retrySync: () => { void refrescarCaja().catch(() => undefined) },
        refrescarCaja,
        getRecord,
        addTicket,
        updateTicket,
        deleteTicket,
        correctAttendance,
        addExpense,
        updateExpense,
        deleteExpense,
        closeDay,
        reopenDay,
        acomodarLimpieza,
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
