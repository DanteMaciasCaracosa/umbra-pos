import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, CheckCircle2, ChevronRight, MessageCircle } from 'lucide-react'
import type { ChatAppointmentAttention, CitaAdmin, Ticket } from '../../types'
import { getCitasPorFecha, markChatAppointmentAttended } from '../../utils/adminApi'
import { useActualizacionAutomatica } from '../../utils/useActualizacionAutomatica'
import { esAdmin } from '../../utils/adminAuth'
import { useChatAttention } from '../../context/ChatAttentionContext'
import { formatTimeMexico } from '../../utils/fechas'

interface CitasCajaProps {
  date: string
  tickets: Ticket[]
  refreshToken: number
  onSelect: (cita: CitaAdmin) => void
  onOpenChat: (cita: CitaAdmin) => void
}

const CitaCard: React.FC<{
  cita: CitaAdmin
  attention: ChatAppointmentAttention | null
  markingAttended: boolean
  onSelect: () => void
  onOpenChat: () => void
  onMarkAttended: () => void
}> = ({ cita, attention, markingAttended, onSelect, onOpenChat, onMarkAttended }) => {
  const admin = esAdmin()
  return (
    <article className="overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-sm">
      <button
        type="button"
        onClick={onSelect}
        className="w-full p-4 text-left transition hover:bg-zinc-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700">
            <CalendarClock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-lg font-bold tabular-nums">{formatTimeMexico(cita.inicio)}</p>
              {cita.visit_registered ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Visita registrada
                </span>
              ) : (
                <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${cita.status_cita === 'inasistencia' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>
                  {cita.status_cita}
                </span>
              )}
              {cita.sin_respuesta_llamadas && cita.status_cita === 'pendiente' && !cita.visit_registered && (
                <span className="rounded-full bg-zinc-600 px-2 py-1 text-[10px] font-bold text-white">No contestó, puede faltar</span>
              )}
            </div>
            <p className="mt-1 break-words text-sm font-semibold text-zinc-800">{cita.cliente_nombre || 'Cliente'}</p>
            {admin && cita.cliente_telefono && (
              <p className="truncate text-xs text-zinc-500">{cita.cliente_telefono}</p>
            )}
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500" aria-hidden="true" />
        </div>
        <p className="mt-3 text-right text-xs font-bold text-zinc-500">
          {admin ? 'Ver cita y cliente' : 'Ver detalle de la cita'}
        </p>
      </button>
      {attention && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800" role="status">
          <p className="text-sm font-bold">{attention.label}</p>
          <p className="mt-0.5 text-xs text-red-700">
            {attention.since ? `Señal · ${formatTimeMexico(attention.since)}` : 'Requiere seguimiento'}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3 text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Abrir chat
            </button>
            <button
              type="button"
              onClick={onMarkAttended}
              disabled={markingAttended}
              className="min-h-11 flex-1 rounded-lg border border-red-200 bg-white px-3 text-sm font-bold text-red-800 disabled:cursor-wait disabled:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {markingAttended ? 'Guardando…' : 'Marcar atendida'}
            </button>
          </div>
        </div>
      )}
    </article>
  )
}

export const CitasCaja: React.FC<CitasCajaProps> = ({ date, tickets, refreshToken, onSelect, onOpenChat }) => {
  const [citas, setCitas] = useState<CitaAdmin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [attentionError, setAttentionError] = useState('')
  const [markingCitaId, setMarkingCitaId] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [showOtherCitas, setShowOtherCitas] = useState(false)
  const { attentionForAppointment, refreshAppointments } = useChatAttention()

  const markAttended = async (cita: CitaAdmin) => {
    setMarkingCitaId(cita.id)
    setAttentionError('')
    try {
      await markChatAppointmentAttended(cita.id)
      refreshAppointments()
    } catch (cause) {
      setAttentionError(cause instanceof Error ? cause.message : 'No se pudo marcar el aviso como atendido.')
    } finally {
      setMarkingCitaId(null)
    }
  }

  const load = useCallback(async () => {
    try {
      const all: CitaAdmin[] = []
      let page = 1
      let totalPages = 1
      do {
        const result = await getCitasPorFecha(date, { page, limit: 200 })
        all.push(...result.data.filter((cita) => !['cancelada', 'cancelada_google'].includes(cita.status_cita)))
        totalPages = result.pagination.totalPages
        page += 1
      } while (page <= totalPages)
      setCitas(all)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las citas de hoy.')
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => { void load() }, [load, refreshToken])
  useEffect(() => {
    const clockId = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(clockId)
  }, [])
  useActualizacionAutomatica(load)

  const ticketedAppointmentIds = useMemo(() => new Set(
    tickets.map((ticket) => ticket.appointmentId).filter((id): id is number => Number.isInteger(id))
  ), [tickets])
  const citasRecientes = useMemo(() => citas
    .filter((cita) => new Date(cita.inicio).getTime() <= now)
    .sort((a, b) => new Date(b.inicio).getTime() - new Date(a.inicio).getTime())
    .slice(0, 6), [citas, now])
  const otrasCitas = useMemo(() => {
    const recentIds = new Set(citasRecientes.map((cita) => cita.id))
    return citas
      .filter((cita) => !recentIds.has(cita.id))
      .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
  }, [citas, citasRecientes])

  const isRegistered = (cita: CitaAdmin) => cita.visit_registered === true || ticketedAppointmentIds.has(cita.id)
  return (
    <section className="border-b border-zinc-200 bg-zinc-50 px-5 py-5 sm:px-6">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-zinc-900">Citas de hoy</h2>
        </div>
        <span className="shrink-0 rounded-full bg-zinc-200 px-3 py-1 text-xs font-bold text-zinc-700">{citas.length}</span>
      </div>

      {error && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {attentionError && <p role="alert" className="rounded-xl mb-3 border-l-4 border-red-600 bg-zinc-950 p-3 text-sm font-semibold text-white">{attentionError}</p>}
      {loading && citas.length === 0 ? (
        <p className="py-6 text-center text-sm font-medium text-zinc-500">Cargando citas…</p>
      ) : citas.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 bg-white p-5 text-center text-sm text-zinc-500">No hay citas programadas para hoy.</p>
      ) : (
        <div className="space-y-5">
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">Las 6 más recientes</h3>
            {citasRecientes.length ? (
                <div className="space-y-2">
                {citasRecientes.map((cita) => (
                  <CitaCard
                    key={cita.id}
                    cita={{ ...cita, visit_registered: isRegistered(cita) }}
                    attention={attentionForAppointment(cita.id)}
                    markingAttended={markingCitaId === cita.id}
                    onSelect={() => onSelect(cita)}
                    onOpenChat={() => onOpenChat(cita)}
                    onMarkAttended={() => { void markAttended(cita) }}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-white p-3 text-sm text-zinc-500">Sin citas recientes</p>
            )}
          </div>

          {otrasCitas.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={showOtherCitas}
                onClick={() => setShowOtherCitas((visible) => !visible)}
                className="w-full rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm font-bold text-zinc-700"
              >
                {showOtherCitas ? 'Ocultar otras citas' : `Mostrar otras citas (${otrasCitas.length})`}
              </button>
              {showOtherCitas && (
                <div className="mt-2 space-y-2">
                  {otrasCitas.map((cita) => (
                    <CitaCard
                      key={cita.id}
                      cita={{ ...cita, visit_registered: isRegistered(cita) }}
                      attention={attentionForAppointment(cita.id)}
                      markingAttended={markingCitaId === cita.id}
                      onSelect={() => onSelect(cita)}
                      onOpenChat={() => onOpenChat(cita)}
                      onMarkAttended={() => { void markAttended(cita) }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
