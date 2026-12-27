import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Phone, Search, Scissors, UserRound, XCircle } from 'lucide-react'
import { CrearTicketModal } from '../Modals/CrearTicketModal'
import { usePos } from '../../context/PosContext'
import type { CitaAdmin, Ticket } from '../../types'
import { cancelarCita, getCita, getCitasPorFecha, markChatAppointmentAttended } from '../../utils/adminApi'
import { esAdmin, getRol } from '../../utils/adminAuth'
import { getTicketBarbers, SERVICES_LIST } from '../../utils/calculations'
import { getMexicoDateKey } from '../../utils/formatting'
import { confirmAndDeleteVisit } from '../../utils/visitDeletion'
import { ChatButton } from '../Chat/ChatButton'
import { AccionesCitaAdmin } from './AccionesCitaAdmin'
import { ClientChat } from './ClientChat'
import type { VisitDeletionResult } from '../../utils/adminApi'
import { pareceTelefono } from '../../utils/gerente'
import { useChatAttention } from '../../context/ChatAttentionContext'
import { formatDateMexico, formatTimeMexico } from '../../utils/fechas'
import { useActualizacionAutomatica } from '../../utils/useActualizacionAutomatica'

const formatDateInputValue = (dateKey: string) => {
  const date = new Date(`${dateKey}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? dateKey
    : new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

const addDateDays = (dateKey: string, days: number) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  if (!Number.isFinite(date.getTime())) return ''
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const statusLabel: Record<string, string> = {
  pendiente: 'Pendiente',
  finalizada: 'Finalizada',
  inasistencia: 'Inasistencia',
  cancelada: 'Cancelada',
  cancelada_google: 'Cancelada',
}

const statusClass: Record<string, string> = {
  pendiente: 'bg-blue-50 text-blue-800',
  finalizada: 'bg-emerald-50 text-emerald-800',
  inasistencia: 'bg-red-50 text-red-800',
  cancelada: 'bg-zinc-100 text-zinc-600',
  cancelada_google: 'bg-zinc-100 text-zinc-600',
}

const isUnansweredAppointment = (cita: CitaAdmin) => cita.sin_respuesta_llamadas === true && cita.status_cita === 'pendiente' && !cita.visit_registered
const isWaitlistBooking = (source?: string | null) => String(source || '').startsWith('waitlist')
const normalizeAgendaQuery = (value: string) => value
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .toLocaleLowerCase('es-MX')
  .trim()

interface CitasAdministracionProps {
  selectedDate: string
  onDateChange: (date: string) => void
  refreshKey: number
  onSelect: (cita: CitaAdmin) => void
  onOpenChat: (cita: CitaAdmin) => void
}

export const CitasAdministracion: React.FC<CitasAdministracionProps> = ({
  selectedDate, onDateChange, refreshKey, onSelect, onOpenChat,
}) => {
  const [citas, setCitas] = useState<CitaAdmin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const [nombreFiltro, setNombreFiltro] = useState('')
  const [nombreFiltroDebounced, setNombreFiltroDebounced] = useState('')
  const [attentionBusyId, setAttentionBusyId] = useState<number | null>(null)
  const [attentionError, setAttentionError] = useState('')
  const admin = esAdmin()
  const { attentionForAppointment, refreshAppointments } = useChatAttention()
  const today = getMexicoDateKey(now)
  const viewingOtherDate = selectedDate !== today
  const maxDate = addDateDays(today, 7)

  const pedido = useRef(0)
  // `silencioso`: actualización de fondo. No borra la lista ni muestra «Cargando» y, si falla, deja lo que ya se veía.
  const load = useCallback(async (date: string, nombre = '', silencioso = false) => {
    const turno = ++pedido.current
    if (!silencioso) {
      setLoading(true)
      setError('')
    }
    if (!admin && pareceTelefono(nombre)) {
      setCitas([])
      setLoading(false)
      return
    }
    try {
      const all: CitaAdmin[] = []
      let page = 1
      let totalPages = 1
      do {
        const response = await getCitasPorFecha(date, {
          page,
          limit: 200,
          ...(!admin && nombre.trim() ? { nombre: nombre.trim() } : {}),
        })
        all.push(...response.data.filter((cita) => !['cancelada', 'cancelada_google'].includes(cita.status_cita)))
        totalPages = response.pagination.totalPages
        page += 1
      } while (page <= totalPages)
      if (turno !== pedido.current) return
      setCitas(all)
      setError('')
    } catch (cause) {
      if (turno !== pedido.current || silencioso) return
      setCitas([])
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las citas de ese día.')
    } finally {
      if (turno === pedido.current) setLoading(false)
    }
  }, [admin])

  // Lo que el cliente agenda, cancela o mueve por WhatsApp aparece solo, sin cambiar de día ni recargar.
  useActualizacionAutomatica(() => load(selectedDate, admin ? '' : nombreFiltroDebounced, true))

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(selectedDate, admin ? '' : nombreFiltroDebounced) }, 250)
    return () => window.clearTimeout(timer)
  }, [load, selectedDate, refreshKey, nombreFiltroDebounced, admin])
  useEffect(() => {
    const timer = window.setTimeout(() => setNombreFiltroDebounced(nombreFiltro), 250)
    return () => window.clearTimeout(timer)
  }, [nombreFiltro])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!admin && selectedDate < today) onDateChange(today)
  }, [admin, selectedDate, today, onDateChange])

  const handleDateChange = (date: string) => {
    if (!date) return
    if (!admin && date < today) {
      setError('El gerente solo puede consultar hoy y los próximos 7 días.')
      return
    }
    if (date > maxDate) {
      setError('Solo se pueden consultar citas hasta 7 días hacia adelante.')
      return
    }
    setError('')
    onDateChange(date)
  }

  const shiftDate = (days: number) => handleDateChange(addDateDays(selectedDate, days))
  const markAttended = async (cita: CitaAdmin) => {
    setAttentionBusyId(cita.id)
    setAttentionError('')
    try {
      await markChatAppointmentAttended(cita.id)
      refreshAppointments()
    } catch (cause) {
      setAttentionError(cause instanceof Error ? cause.message : 'No se pudo marcar el aviso como atendido.')
    } finally {
      setAttentionBusyId(null)
    }
  }
  const visibleAppointments = admin && nombreFiltro.trim()
    ? citas.filter((cita) => normalizeAgendaQuery(cita.cliente_nombre || '')
      .includes(normalizeAgendaQuery(nombreFiltro)))
    : citas
  const attentionCount = visibleAppointments.filter((cita) => attentionForAppointment(cita.id)).length
  const activeAppointment = visibleAppointments.find((cita) => {
    const start = Date.parse(cita.inicio)
    const end = Date.parse(cita.fin || '') || start + 20 * 60_000
    return now >= start && now < end
  })

  return (
    <div className="space-y-4 px-4 py-4 sm:px-6">
      <section className="border-b border-zinc-200 pb-4">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <CalendarDays className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold leading-tight text-zinc-900 sm:text-xl">
                Agenda <span className="font-sans text-sm font-semibold text-zinc-500">{viewingOtherDate ? '' : 'de hoy'}</span>
              </h2>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-lg font-black tabular-nums leading-none text-zinc-900">
              {visibleAppointments.length}<span className="ml-1 font-sans text-xs font-semibold text-zinc-500">citas</span>
            </p>
            <p className={`mt-1 text-xs font-bold ${attentionCount > 0 ? 'text-red-600' : 'text-zinc-500'}`}>
              {attentionCount} por atender
            </p>
          </div>
        </div>

        <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] gap-2">
          <button
            type="button"
            onClick={() => shiftDate(-1)}
            disabled={!admin && selectedDate <= today}
            aria-label="Día anterior"
            className="rounded-xl inline-flex min-h-11 items-center justify-center border border-zinc-200 bg-white text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <label className="rounded-xl relative flex min-h-11 min-w-0 items-center justify-center border border-zinc-200 bg-white px-2 text-xs font-semibold text-zinc-900 sm:text-sm focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-red-600">
            <span aria-hidden="true" className="inline-block first-letter:uppercase">{formatDateInputValue(selectedDate)}</span>
            <span className="sr-only">Seleccionar fecha</span>
            <input
              type="date"
              aria-label="Seleccionar fecha"
              value={selectedDate}
              min={admin ? undefined : today}
              max={maxDate}
              onChange={(event) => handleDateChange(event.target.value)}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          <button
            type="button"
            onClick={() => shiftDate(1)}
            disabled={selectedDate >= maxDate}
            aria-label="Día siguiente"
            className="rounded-xl inline-flex min-h-11 items-center justify-center border border-zinc-200 bg-white text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        {viewingOtherDate && (
        <button
          type="button"
          onClick={() => handleDateChange(today)}
          className="rounded-xl mt-2 min-h-11 w-full border border-zinc-900 bg-zinc-900 px-3 text-sm font-bold text-white hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
        >
          Ir a hoy
        </button>
        )}
        <label className="relative mt-3 block">
          <span className="sr-only">{admin ? 'Filtrar agenda por nombre' : 'Filtrar por nombre registrado'}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input
            type="search"
            value={nombreFiltro}
            onChange={(event) => setNombreFiltro(event.target.value)}
            placeholder={admin ? 'Filtrar por nombre' : 'Nombre registrado'}
            autoComplete="off"
            className="rounded-2xl min-h-11 w-full border border-zinc-200 bg-white pl-10 pr-3 text-base text-zinc-900 placeholder:text-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
          />
        </label>
      </section>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-6">
      <div className="min-w-0">
      {error && <p role="alert" className="rounded-xl mb-3 border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
      {attentionError && <p role="alert" className="rounded-xl mb-3 border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{attentionError}</p>}
      {loading ? (
        <p role="status" className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">Cargando citas…</p>
      ) : visibleAppointments.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
          {nombreFiltro.trim() ? 'No hay citas con ese nombre en esta fecha.' : 'No hay citas para esta fecha.'}
        </p>
      ) : (
        <ol className="relative border-l border-zinc-200">
          {visibleAppointments.map((cita) => {
            const attention = attentionForAppointment(cita.id)
            const start = Date.parse(cita.inicio)
            const end = Date.parse(cita.fin || cita.inicio) || start + 20 * 60_000
            const active = now >= start && now < end
            return (
              <li key={cita.id} className={`relative pb-3 pl-4 ${attention ? 'border-l-4 border-red-600 pl-3' : ''}`}>
                <span className={`rounded-full absolute -left-[5px] top-5 h-2 w-2 border border-white ${active || attention ? 'bg-red-600' : 'bg-zinc-500'}`} aria-hidden="true" />
                <article className={`overflow-hidden rounded-2xl border ${isUnansweredAppointment(cita) ? 'border-zinc-400 bg-zinc-200' : 'border-zinc-200 bg-white'} ${active ? 'border-l-4 border-l-red-600' : ''}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(cita)}
                    className="flex min-h-[76px] w-full items-center gap-3 px-3 py-3 text-left text-zinc-900 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 sm:px-4"
                  >
                    <span className="w-[5.25rem] shrink-0 whitespace-nowrap text-sm font-bold tabular-nums text-zinc-900">
                      {formatTimeMexico(cita.inicio)}
                    </span>
                    <span className="h-10 w-px shrink-0 bg-zinc-200" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="min-w-0 break-words text-sm font-bold sm:text-base">{cita.cliente_nombre || (admin ? 'Cliente' : 'Cliente sin registro')}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${statusClass[cita.status_cita] || 'bg-zinc-100 text-zinc-700'}`}>
                          {statusLabel[cita.status_cita] || cita.status_cita}
                        </span>
                        {isUnansweredAppointment(cita) && (
                          <span className="rounded-full bg-zinc-600 px-2.5 py-0.5 text-xs font-bold text-white">No contestó, puede faltar</span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs text-zinc-500">
                        {[
                          cita.fin ? `Hasta ${formatTimeMexico(cita.fin)}` : '',
                          isWaitlistBooking(cita.source) ? 'Lista de espera' : '',
                          cita.visit_registered ? 'Visita registrada' : '',
                          admin ? cita.cliente_telefono : '',
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden="true" />
                  </button>
                  {attention && (
                    <div role="status" className="flex flex-col gap-2 border-t border-red-200 bg-red-50 px-3 py-3 text-red-800 sm:flex-row sm:items-center sm:justify-between sm:px-4">
                      <div>
                        <p className="text-sm font-bold">{attention.label}</p>
                        <p className="mt-0.5 text-xs text-red-700">
                          {attention.since ? `Señal recibida ${formatTimeMexico(attention.since)}` : 'Requiere seguimiento'}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        {(admin ? Boolean(cita.cliente_telefono) : true) && (
                          <button
                            type="button"
                            onClick={() => onOpenChat(cita)}
                            className="rounded-xl min-h-11 flex-1 bg-zinc-900 px-3 text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                          >
                            Abrir chat
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={attentionBusyId === cita.id}
                          onClick={() => { void markAttended(cita) }}
                          className="rounded-xl min-h-11 flex-1 whitespace-nowrap border border-red-200 bg-white px-3 text-sm font-bold text-red-800 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                        >
                          {attentionBusyId === cita.id ? 'Guardando…' : 'Marcar atendida'}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              </li>
            )
          })}
        </ol>
      )}
      </div>
      <aside className="rounded-2xl hidden border border-zinc-200 bg-white px-4 py-4 shadow-sm lg:sticky lg:top-4 lg:block" aria-label="Resumen del turno">
        <h3 className="text-base font-bold text-zinc-900">Este día</h3>
        <p className="mt-1 text-sm first-letter:uppercase text-zinc-500">{formatDateInputValue(selectedDate)}</p>
        <dl className="mt-5 divide-y divide-zinc-200 border-y border-zinc-200">
          <div className="flex items-baseline justify-between gap-3 py-3">
            <dt className="text-sm text-zinc-500">Citas</dt>
            <dd className="text-lg font-black tabular-nums text-zinc-900">{visibleAppointments.length}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-3">
            <dt className="text-sm text-zinc-500">Por atender</dt>
            <dd className={`text-lg font-black tabular-nums ${attentionCount > 0 ? 'text-red-600' : 'text-zinc-900'}`}>{attentionCount}</dd>
          </div>
          <div className="py-3">
            <dt className="text-xs font-bold text-zinc-500">Cita en curso</dt>
            <dd className="mt-1 text-sm font-bold text-zinc-900">
              {activeAppointment
                ? `${formatTimeMexico(activeAppointment.inicio)} · ${activeAppointment.cliente_nombre || 'Cliente sin registro'}`
                : 'No hay una cita en curso'}
            </dd>
          </div>
        </dl>
      </aside>
      </div>
    </div>
  )
}

interface CitaAdministracionDetalleProps {
  desdeCaja?: boolean
  cita: CitaAdmin
  onBack: () => void
  onChanged: () => void
  onViewClient: (telefono: string, nombre: string) => void
  dayClosed?: boolean
}

export const CitaAdministracionDetalle: React.FC<CitaAdministracionDetalleProps> = ({ cita, onBack, onChanged, onViewClient, dayClosed = false, desdeCaja = false }) => {
  const { records, addTicket, updateTicket, deleteTicket, correctAttendance, setNavHidden } = usePos()
  const { attentionForAppointment, refreshAppointments } = useChatAttention()
  const [appointment, setAppointment] = useState(cita)
  const [modal, setModal] = useState<'register' | 'edit' | 'correct-register' | null>(null)
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const [correctionTarget, setCorrectionTarget] = useState<'finalizada' | 'inasistencia'>('inasistencia')
  const [correctionReason, setCorrectionReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showChat, setShowChat] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [attentionBusy, setAttentionBusy] = useState(false)
  const admin = esAdmin()
  const visitDate = getMexicoDateKey(appointment.inicio)
  const visitTicket = appointment.visit_ticket
    || records[visitDate]?.tickets.find((ticket) => ticket.appointmentId === appointment.id)
    || null
  const defaultBarbers = records[visitDate]?.barberSelectionDefault

  useEffect(() => {
    let cancelled = false
    setAppointment(cita)
    getCita(cita.id)
      .then((fullAppointment) => { if (!cancelled) setAppointment(fullAppointment) })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el detalle de la cita.')
      })
    return () => { cancelled = true }
  }, [cita])
  // Si el cliente la cancela o la mueve por WhatsApp mientras el detalle está abierto, se ve aquí mismo.
  const editando = saving || modal !== null || correctionOpen
  useActualizacionAutomatica(async () => {
    if (editando) return
    const reciente = await getCita(cita.id)
    setAppointment((actual) => (actual.id === reciente.id ? reciente : actual))
  })
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    // The visit modal is rendered from the appointment detail, outside CajaHoy's modal state.
    setNavHidden(modal !== null || correctionOpen)
    return () => setNavHidden(false)
  }, [modal, correctionOpen, setNavHidden])

  const canRegister = () => {
    if (appointment.visit_registered) return false
    if (appointment.status_cita === 'inasistencia') return false
    if (dayClosed) return false
    if (!['pendiente', 'finalizada'].includes(appointment.status_cita)) return false
    const start = new Date(appointment.inicio).getTime()
    return now >= start && now < start + 2 * 60 * 60 * 1000
  }
  const canCancel = appointment.status_cita === 'pendiente'
    && now < new Date(appointment.inicio).getTime() + 2 * 60 * 60 * 1000
  // En las citas, el gerente tiene los mismos permisos que el administrador (19-dic-2026).
  const citaStaff = admin || getRol() === 'gerente'
  const canDeleteVisit = Boolean(visitTicket) && citaStaff
  const hasVisit = Boolean(appointment.visit_registered || visitTicket)
  const canCorrectAttendance = now >= new Date(appointment.inicio).getTime() && citaStaff
    && ['pendiente', 'finalizada', 'inasistencia'].includes(appointment.status_cita)
  // Para que «Qué hacer ahora» nunca quede como un título sin nada debajo.
  const sinAcciones = !(appointment.visit_registered && visitTicket) && !canRegister()
    && !canCorrectAttendance && !canCancel
    && !(!appointment.visit_registered && ['pendiente', 'finalizada'].includes(appointment.status_cita))
    && !['cancelada', 'cancelada_google'].includes(appointment.status_cita)
  const appointmentAttention = attentionForAppointment(appointment.id)
  const chatStartsAt = new Date(appointment.inicio).getTime() - 60 * 60 * 1000
  const chatEndsAt = new Date(appointment.inicio).getTime() + 60 * 60 * 1000
  const managerChatAllowed = !admin
    && ['pendiente', 'finalizada'].includes(appointment.status_cita)
    && getMexicoDateKey(appointment.inicio) === getMexicoDateKey(now)
    && now >= chatStartsAt
    && now <= chatEndsAt

  const markAppointmentAttended = async () => {
    setAttentionBusy(true)
    setError('')
    try {
      await markChatAppointmentAttended(appointment.id)
      refreshAppointments()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo marcar el aviso como atendido.')
    } finally {
      setAttentionBusy(false)
    }
  }

  const saveVisit = async (ticket: Ticket, applyBarberSelectionToDay = false) => {
    setSaving(true)
    setError('')
    try {
      let savedTicket: Ticket
      if (modal === 'edit' && visitTicket) {
        await updateTicket(visitDate, visitTicket.id, ticket, applyBarberSelectionToDay)
        savedTicket = {
          ...ticket,
          registeredBy: visitTicket.registeredBy || getRol(),
          registeredAt: visitTicket.registeredAt,
          appointmentId: appointment.id,
          appointmentStart: appointment.inicio,
        }
      } else {
        savedTicket = await addTicket(visitDate, ticket, applyBarberSelectionToDay)
      }
      setAppointment((current) => ({
        ...current,
        status_cita: current.status_cita === 'inasistencia' || current.status_cita === 'pendiente'
          ? 'finalizada' : current.status_cita,
        visit_registered: true,
        visit_ticket_id: savedTicket.id,
        visit_registered_by: savedTicket.registeredBy || getRol(),
        visit_registered_at: savedTicket.registeredAt || new Date().toISOString(),
        visit_ticket: savedTicket,
      }))
      setModal(null)
      onChanged()
    } finally {
      setSaving(false)
    }
  }

  const openAttendanceCorrection = () => {
    setCorrectionTarget(appointment.status_cita === 'inasistencia' ? 'finalizada' : 'inasistencia')
    setCorrectionReason('')
    setError('')
    setCorrectionOpen(true)
  }

  const saveAttendanceCorrection = async (
    ticket?: Ticket,
    applyBarberSelectionToDay = false,
  ) => {
    if (correctionReason.trim().length < 5) {
      setError('Escribe un motivo administrativo de al menos 5 caracteres.')
      throw new Error('Escribe un motivo administrativo de al menos 5 caracteres.')
    }
    if (correctionTarget === 'inasistencia' && hasVisit) {
      const confirmed = window.confirm(
        'La cita quedará como inasistencia. El ticket activo se anulará y dejará de contar en caja, comisiones y propinas. ¿Continuar?'
      )
      if (!confirmed) {
        if (ticket) throw new Error('Corrección cancelada.')
        return
      }
    }
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const result = await correctAttendance(
        appointment.id, correctionTarget, correctionReason, ticket, applyBarberSelectionToDay
      )
      setAppointment((current) => {
        const ticketWasVoided = Boolean(
          result.ticketVoidedId && String(current.visit_ticket_id || visitTicket?.id) === String(result.ticketVoidedId)
        )
        const savedTicket = result.ticket || (ticketWasVoided ? null : current.visit_ticket || visitTicket)
        const status = result.statusSyncPending ? current.status_cita : result.status_cita
        return {
          ...current,
          status_cita: status,
          visit_registered: result.ticket ? true : ticketWasVoided ? false : current.visit_registered,
          visit_ticket_id: result.ticket?.id || (ticketWasVoided ? undefined : current.visit_ticket_id),
          visit_registered_by: result.ticket?.registeredBy || (ticketWasVoided ? undefined : current.visit_registered_by),
          visit_registered_at: result.ticket?.registeredAt || (ticketWasVoided ? undefined : current.visit_registered_at),
          visit_ticket: savedTicket,
        }
      })
      setCorrectionOpen(false)
      setModal(null)
      setSuccess(result.statusSyncPending
        ? result.mensaje
        : `${result.mensaje}${result.apologyStatus === 'pending_template'
          ? ' No hay una plantilla activa de disculpa; no se envió ningún mensaje improvisado.' : ''}`)
      onChanged()
    } catch (cause) {
      if (!(cause instanceof Error && cause.message === 'Corrección cancelada.')) {
        setError(cause instanceof Error ? cause.message : 'No se pudo corregir la asistencia.')
      }
      if (ticket) throw cause
    } finally {
      setSaving(false)
    }
  }

  const saveCorrectionTicket = (ticket: Ticket, applyBarberSelectionToDay = false) =>
    saveAttendanceCorrection(ticket, applyBarberSelectionToDay)

  const cancelAppointment = async () => {
    if (!canCancel) return
    const confirmed = window.confirm(
      `¿Cancelar la cita de ${appointment.cliente_nombre || 'este cliente'} del ${formatDateMexico(appointment.inicio)} a las ${formatTimeMexico(appointment.inicio)}?`
    )
    if (!confirmed) return
    setSaving(true)
    setError('')
    try {
      await cancelarCita(appointment.id)
      setAppointment((current) => ({ ...current, status_cita: 'cancelada' }))
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cancelar la cita.')
    } finally {
      setSaving(false)
    }
  }

  const deleteVisit = async () => {
    if (!visitTicket || !canDeleteVisit) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const deletionResult: {value?: VisitDeletionResult} = {}
      const outcome = await confirmAndDeleteVisit({
        appointmentStart: appointment.inicio,
        confirm: (message) => window.confirm(message),
        deleteVisit: async (confirmAfterTwoHours) => {
          deletionResult.value = await deleteTicket(visitDate, visitTicket.id, confirmAfterTwoHours)
        },
      })
      if (!outcome.deleted) return
      const deletion = deletionResult.value
      const nextStatus = deletion?.appointmentStatus || (outcome.confirmedAfterTwoHours ? 'inasistencia' : 'pendiente')
      const markedNoShow = nextStatus === 'inasistencia'
      setAppointment((current) => ({
        ...current,
        status_cita: nextStatus,
        visit_registered: false,
        visit_ticket_id: undefined,
        visit_registered_by: undefined,
        visit_registered_at: undefined,
        visit_ticket: null,
      }))
      setSuccess(deletion?.statusSyncPending
        ? 'Se eliminó el ticket. La cita y la notificación quedaron pendientes de sincronización; el sistema reintentará la inasistencia automáticamente.'
        : markedNoShow
          ? deletion?.noShowNotificationSent
          ? deletion?.noShowCalendarColorApplied
            ? 'Registro eliminado. La cita quedó como inasistencia, WhatsApp aceptó la notificación y Calendar quedó marcado en rojo.'
            : 'Registro eliminado. La cita quedó como inasistencia y WhatsApp aceptó la notificación; Calendar se está sincronizando.'
          : 'Registro eliminado. La cita quedó como inasistencia; la notificación y el color de Calendar quedaron en la cola de reintento.'
        : 'Registro eliminado. La cita volvió a Pendiente; el sistema la revisará al cumplirse las 2 horas.')
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo eliminar el registro de la visita.')
    } finally {
      setSaving(false)
    }
  }

  if (showChat) {
    return (
      <ClientChat
        telefono={admin ? appointment.cliente_telefono : undefined}
        citaId={admin ? undefined : appointment.id}
        nombre={appointment.cliente_nombre || ''}
        backLabel="Detalle de cita"
        onBack={() => setShowChat(false)}
      />
    )
  }

  return (
    <div className="detalle-cita min-h-full bg-zinc-50 pb-6">
      <header className="border-b border-zinc-200 bg-white px-4 py-3 sm:px-6">
        <button type="button" onClick={onBack} className="mb-1 inline-flex min-h-11 items-center gap-2 px-2 text-sm font-bold text-zinc-500 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
          <ArrowLeft className="h-4 w-4" /> {desdeCaja ? 'Volver a Caja Hoy' : 'Volver a la agenda'}
        </button>
        <h1 className="text-2xl font-bold text-zinc-900">Detalle de cita</h1>
      </header>

      <div className="flex flex-col gap-3 px-4 py-3 sm:px-6 lg:mx-auto lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)] lg:items-start lg:gap-5">
        <div className="order-2 space-y-4 lg:order-none">
        <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="rounded-full flex h-10 w-10 shrink-0 items-center justify-center bg-zinc-100 text-zinc-700">
              <UserRound className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {admin ? (
                  <button
                    type="button"
                    onClick={() => onViewClient(appointment.cliente_telefono || '', appointment.cliente_nombre || 'Cliente')}
                    aria-label={`Abrir perfil de ${appointment.cliente_nombre || 'Cliente'}`}
                    className="min-h-9 min-w-0 break-words text-left text-lg font-bold text-zinc-900 underline decoration-zinc-200 underline-offset-4 hover:decoration-zinc-900"
                  >
                    {appointment.cliente_nombre || 'Cliente'}
                  </button>
                ) : (
                  <span className="min-w-0 break-words text-lg font-bold text-zinc-900">
                    {appointment.cliente_nombre || 'Cliente sin registro'}
                  </span>
                )}
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${statusClass[appointment.status_cita] || 'bg-zinc-100 text-zinc-700'}`}>
                  {statusLabel[appointment.status_cita] || appointment.status_cita}
                </span>
                {isUnansweredAppointment(appointment) && (
                  <span className="rounded-full bg-zinc-600 px-2.5 py-0.5 text-xs font-bold text-white">No contestó, puede faltar</span>
                )}
                {isWaitlistBooking(appointment.source) && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                    Lista de espera
                  </span>
                )}
              </div>
              {admin && appointment.cliente_telefono && (
                <p className="mt-1 flex items-center gap-2 text-sm text-zinc-500">
                  <Phone className="h-4 w-4" />{appointment.cliente_telefono}
                </p>
              )}
              <p className="mt-2 text-sm font-semibold first-letter:uppercase text-zinc-500">{formatDateMexico(appointment.inicio)}</p>
              <p className="text-lg font-bold tabular-nums text-zinc-900">
                {formatTimeMexico(appointment.inicio)}
                <span className="ml-2 text-sm font-medium text-zinc-500">
                  {appointment.fin ? `a ${formatTimeMexico(appointment.fin)}` : ''}
                </span>
              </p>
            </div>
          </div>
          {admin ? (
            appointment.cliente_telefono
              ? <ChatButton telefono={appointment.cliente_telefono} onClick={() => setShowChat(true)} className="mt-3 w-full" />
              : <p className="mt-4 rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-500">Esta cita no tiene teléfono disponible para abrir el chat.</p>
          ) : managerChatAllowed ? (
              <button
                type="button"
                onClick={() => setShowChat(true)}
                className="rounded-xl mt-4 min-h-12 w-full bg-zinc-900 px-4 py-3 text-sm font-bold text-white hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              >
                Abrir chat de esta cita
              </button>
            ) : (
              <p className="mt-4 rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-500">
                Chat no disponible. Solo se puede atender en la hora anterior y posterior a una cita activa de hoy.
                {['pendiente', 'finalizada'].includes(appointment.status_cita)
                  && getMexicoDateKey(appointment.inicio) === getMexicoDateKey(now)
                  && <span className="mt-1 block font-semibold tabular-nums">
                    Horario de atención: {formatTimeMexico(new Date(chatStartsAt).toISOString())}–{formatTimeMexico(new Date(chatEndsAt).toISOString())}
                  </span>}
              </p>
            )}

          {appointmentAttention && (
            <section className="rounded-2xl mt-3 border border-red-200 bg-red-50 px-3 py-3 text-red-800" aria-label="Aviso de atención">
              <p className="text-sm font-bold">{appointmentAttention.label}</p>
              <p className="mt-1 text-xs text-red-700">
                {appointmentAttention.since ? `Señal recibida ${formatTimeMexico(appointmentAttention.since)}` : 'Requiere seguimiento'}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowChat(true)}
                  disabled={!admin && !managerChatAllowed}
                  className="rounded-xl min-h-11 flex-1 bg-zinc-900 px-3 text-sm font-bold text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Abrir chat
                </button>
                <button
                  type="button"
                  onClick={() => { void markAppointmentAttended() }}
                  disabled={attentionBusy}
                  className="rounded-xl min-h-11 flex-1 whitespace-nowrap border border-red-200 bg-white px-3 text-sm font-bold text-red-800 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {attentionBusy ? 'Guardando…' : 'Marcar atendida'}
                </button>
              </div>
            </section>
          )}

          {appointment.visit_registered && (
            <div className="mt-5 border-t border-zinc-200 pt-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-bold text-zinc-900"><Scissors className="h-4 w-4 text-red-600" />Servicios registrados</p>
              {visitTicket?.items?.length ? (
                <ul className="space-y-2 text-sm text-zinc-800">
                  {visitTicket.items.map((item) => <li key={item.serviceId}>{item.quantity} × {SERVICES_LIST.find((service) => service.id === item.serviceId)?.name || item.serviceId}</li>)}
                </ul>
              ) : <p className="text-sm text-zinc-500">No se encontraron servicios en el ticket.</p>}
              {visitTicket?.items?.length ? (
                <p className="mt-3 text-sm text-zinc-700"><span className="font-semibold">Participaron:</span> {getTicketBarbers(visitTicket, visitDate).join(', ')}</p>
              ) : null}
              {visitTicket?.notes && <p className="mt-3 text-sm text-zinc-600">{visitTicket.notes}</p>}
            </div>
          )}
        </section>

        {!admin && (
          <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
            <h2 className="text-base font-bold text-zinc-900">Historial anterior</h2>
            <p className="mt-1 text-sm text-zinc-500">Solo fecha, hora y estado de citas anteriores.</p>
            {appointment.historial?.length ? (
              <ol className="mt-4 divide-y divide-zinc-200">
                {appointment.historial.map((item, index) => (
                  <li key={`${item.inicio}-${index}`} className="flex min-h-14 items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold first-letter:uppercase text-zinc-900">{formatDateMexico(item.inicio)}</span>
                      <span className="mt-0.5 block text-sm font-bold tabular-nums text-zinc-500">{formatTimeMexico(item.inicio)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${statusClass[item.status_cita] || 'bg-zinc-100 text-zinc-700'}`}>
                      {statusLabel[item.status_cita] || item.status_cita}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-zinc-500">No hay citas anteriores registradas.</p>
            )}
          </section>
        )}
        </div>

        {/* En celular «Qué hacer ahora» va primero: registrar visita es lo que más se usa. */}
        <div className="order-1 space-y-4 lg:order-none lg:sticky lg:top-3">
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
        {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{success}</p>}

        {admin ? (
          <AccionesCitaAdmin
            inicio={appointment.inicio}
            statusCita={appointment.status_cita}
            now={now}
            saving={saving}
            visitRegistered={Boolean(appointment.visit_registered && visitTicket)}
            canRegister={canRegister()}
            canEditVisit={Boolean(appointment.visit_registered && visitTicket)}
            canDeleteVisit={canDeleteVisit}
            canCorrectAttendance={canCorrectAttendance}
            canCancel={canCancel}
            dayClosed={dayClosed}
            onRegister={() => setModal('register')}
            onEditVisit={() => setModal('edit')}
            onDeleteVisit={() => void deleteVisit()}
            onCorrectAttendance={openAttendanceCorrection}
            onCancel={() => void cancelAppointment()}
          />
        ) : (
        <section className="rounded-3xl space-y-3 border border-zinc-200 bg-white p-4 shadow-sm">
          <h3 className="text-base font-bold text-zinc-900">Qué hacer ahora</h3>
          {appointment.visit_registered && visitTicket ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModal('edit')}
                className="rounded-2xl flex min-h-12 w-full items-center justify-center gap-2 bg-zinc-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              >
                <Scissors className="h-4 w-4" /> Editar servicios del ticket
              </button>
              {canDeleteVisit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void deleteVisit()}
                  className="rounded-2xl flex min-h-12 w-full items-center justify-center gap-2 border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                >
                  Eliminar registro
                </button>
              )}
            </>
          ) : canRegister() ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setModal('register')}
              className="rounded-2xl flex min-h-12 w-full items-center justify-center gap-2 bg-zinc-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              <Scissors className="h-4 w-4" /> Registrar visita
            </button>
          ) : null}

          {canCorrectAttendance && (
            <button
              type="button"
              disabled={saving}
              onClick={openAttendanceCorrection}
              className="rounded-2xl flex min-h-12 w-full items-center justify-center gap-2 border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              <Scissors className="h-4 w-4" /> Corregir asistencia
            </button>
          )}

          {canCancel && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void cancelAppointment()}
              className="rounded-2xl flex min-h-12 w-full items-center justify-center gap-2 border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              <XCircle className="h-4 w-4" /> Cancelar cita en nombre del cliente
            </button>
          )}
          {!appointment.visit_registered && !canRegister()
            && ['pendiente', 'finalizada'].includes(appointment.status_cita)
            && <p className="rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-500">{dayClosed ? 'La caja de ese día está cerrada.' : 'El registro se habilita desde la hora de la cita y durante las siguientes 2 horas.'}</p>}
          {appointment.status_cita === 'cancelada' || appointment.status_cita === 'cancelada_google'
            ? <p className="rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-500">Esta cita ya está cancelada.</p> : null}
          {sinAcciones && (
            <p className="rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-500">
              {appointment.visit_registered ? 'La visita de esta cita ya está registrada.' : 'No hay nada pendiente en esta cita.'}
            </p>
          )}
        </section>
        )}
        </div>
      </div>

      {correctionOpen && (
        <div className="fixed inset-0 z-[9998] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="attendance-correction-title"
            className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl sm:p-6"
          >
            <div className="mb-4">
              <h2 id="attendance-correction-title" className="text-xl font-black text-zinc-900">
                Corregir asistencia
              </h2>
              <p className="mt-1 text-sm text-zinc-600">
                Estado actual: <strong>{statusLabel[appointment.status_cita] || appointment.status_cita}</strong>
                {' · '}{formatDateMexico(appointment.inicio)} · {formatTimeMexico(appointment.inicio)}
              </p>
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-bold text-zinc-800">Estado correcto</legend>
              {([
                ['finalizada', 'Asistió'],
                ['inasistencia', 'No asistió'],
              ] as const).filter(() => citaStaff).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-bold ${
                    correctionTarget === value
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-800'
                  }`}
                >
                  <input
                    type="radio"
                    name="attendance-correction-status"
                    value={value}
                    checked={correctionTarget === value}
                    onChange={() => setCorrectionTarget(value)}
                    className="h-4 w-4 accent-amber-500"
                  />
                  {label}
                </label>
              ))}
            </fieldset>

            {correctionTarget === 'inasistencia' && hasVisit && (
              <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                El ticket activo se anulará y dejará de sumar en caja, comisiones y propinas. El registro histórico del ticket se conservará para auditoría.
              </p>
            )}
            {correctionTarget === 'finalizada' && !hasVisit && (
              <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
                Puedes registrar los servicios reales ahora. Si lo dejas para después, vuelve a abrir “Corregir asistencia” para añadir el ticket.
              </p>
            )}

            <label className="mt-4 block text-sm font-bold text-zinc-800" htmlFor="attendance-correction-reason">
              Motivo administrativo (obligatorio)
            </label>
            <textarea
              id="attendance-correction-reason"
              value={correctionReason}
              maxLength={500}
              onChange={(event) => setCorrectionReason(event.target.value)}
              rows={3}
              placeholder="Ej. El barbero olvidó registrar la visita."
              className="mt-2 w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm text-zinc-900 outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10"
            />
            <p className="mt-1 text-right text-xs text-zinc-500">{correctionReason.length}/500</p>

            {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}

            <div className="mt-4 grid gap-2">
              {correctionTarget === 'finalizada' && !hasVisit && (
                <button
                  type="button"
                  disabled={saving || correctionReason.trim().length < 5}
                  onClick={() => {
                    if (correctionReason.trim().length < 5) {
                      setError('Escribe un motivo administrativo de al menos 5 caracteres.')
                      return
                    }
                    setCorrectionOpen(false)
                    setModal('correct-register')
                  }}
                  className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  Guardar y registrar servicios
                </button>
              )}
              <button
                type="button"
                disabled={saving || correctionReason.trim().length < 5}
                onClick={() => void saveAttendanceCorrection()}
                className="w-full rounded-xl bg-zinc-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Guardando…' : correctionTarget === 'finalizada' ? 'Guardar como asistió' : 'Guardar como inasistencia'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setCorrectionOpen(false)}
                className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-sm font-bold text-zinc-700"
              >
                Cancelar
              </button>
            </div>
          </section>
        </div>
      )}

      {modal && (
        <CrearTicketModal
          editingTicket={modal === 'edit' ? (visitTicket || undefined) : undefined}
          appointment={appointment}
          defaultDate={visitDate}
          defaultBarbers={defaultBarbers}
          onClose={() => {
            if (modal === 'correct-register') setCorrectionOpen(true)
            setModal(null)
          }}
          onSave={modal === 'correct-register' ? saveCorrectionTicket : saveVisit}
        />
      )}
    </div>
  )
}
