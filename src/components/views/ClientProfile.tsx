import React, { useState, useEffect } from 'react'
import {
  ArrowLeft,
  User,
  Phone,
  Calendar,
  CalendarX,
  Ban,
  ShieldCheck,
  History,
  UserCheck,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { getCliente, banearCliente, desbanearCliente, getCitasCliente, cancelarCita, ajustarInasistencias } from '../../utils/adminApi'
import { ClientePerfil, HistorialEvento, CitaAdmin, Ticket } from '../../types'
import { formatDateTime, formatDateFull, getMexicoDateKey } from '../../utils/formatting'
import { ConfirmModal } from '../Modals/ConfirmModal'
import { AjustarInasistenciasModal } from '../Modals/AjustarInasistenciasModal'
import { CrearTicketModal } from '../Modals/CrearTicketModal'
import { usePos } from '../../context/PosContext'
import { getTicketBarbers, SERVICES_LIST } from '../../utils/calculations'
import { ChatButton } from '../Chat/ChatButton'
import { ClientChat } from './ClientChat'

interface ClientProfileProps {
  telefono: string
  nombre: string
  onBack: () => void
}

const statusLabel: Record<string, string> = {
  pendiente: 'Pendiente',
  finalizada: 'Finalizada',
  cancelada: 'Cancelada',
  cancelada_google: 'Cancelada',
  inasistencia: 'Inasistencia',
}

const statusColor: Record<string, string> = {
  pendiente: 'bg-blue-50 text-blue-700 border-blue-200',
  finalizada: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelada: 'bg-zinc-100 text-zinc-500 border-zinc-200',
  inasistencia: 'bg-red-50 text-red-700 border-red-200',
}

const eventoMeta = (ev: HistorialEvento) => {
  return {
    icon: ev.reason_type === 'ban' ? <Ban className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />,
    color: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    label: ev.reason_type === 'ban' ? 'Cliente baneado' : 'Cliente desbaneado',
    motivo: ev.motivo || '',
  }
}

export const ClientProfile: React.FC<ClientProfileProps> = ({ telefono, onBack }) => {
  const { addTicket, getRecord, setNavHidden } = usePos()
  const [perfil, setPerfil] = useState<ClientePerfil | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [showNoShowAdjustModal, setShowNoShowAdjustModal] = useState(false)
  const [noShowAdjustBusy, setNoShowAdjustBusy] = useState(false)

  const [showBanModal, setShowBanModal] = useState(false)
  const [showUnbanModal, setShowUnbanModal] = useState(false)

  const [showCitas, setShowCitas] = useState(false)
  const [showChat, setShowChat] = useState(false)
  const [citas, setCitas] = useState<CitaAdmin[]>([])
  const [citasLoading, setCitasLoading] = useState(false)
  const [citasError, setCitasError] = useState('')
  const [citasSuccess, setCitasSuccess] = useState('')
  const [citasPage, setCitasPage] = useState(1)
  const [citasTotalPages, setCitasTotalPages] = useState(1)
  const [correctionAppointment, setCorrectionAppointment] = useState<CitaAdmin | null>(null)
  const [citaToCancel, setCitaToCancel] = useState<CitaAdmin | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)

  useEffect(() => {
    setNavHidden(!!correctionAppointment || !!citaToCancel || showNoShowAdjustModal)
    return () => setNavHidden(false)
  }, [correctionAppointment, citaToCancel, showNoShowAdjustModal, setNavHidden])

  const loadCitas = async (page: number) => {
    setCitasLoading(true)
    setCitasError('')
    try {
      const r = await getCitasCliente(telefono, { page })
      setCitas(r.data)
      setCitasPage(r.pagination.page)
      setCitasTotalPages(r.pagination.totalPages)
    } catch (e) {
      setCitasError((e as Error).message)
    } finally {
      setCitasLoading(false)
    }
  }

  const openCitas = () => {
    setShowCitas(true)
    setCitasSuccess('')
    loadCitas(1)
  }

  const handleCancelAppointment = async () => {
    if (!citaToCancel) return
    setCancelBusy(true)
    setCitasError('')
    setCitasSuccess('')
    try {
      const result = await cancelarCita(citaToCancel.id)
      setCitaToCancel(null)
      setCitasSuccess(result.mensaje || 'La cita se canceló correctamente.')
      await Promise.all([load(), loadCitas(citasPage)])
    } catch (cause) {
      setCitasError(cause instanceof Error ? cause.message : 'No se pudo cancelar la cita.')
    } finally {
      setCancelBusy(false)
    }
  }

  const handleCorrectNoShow = async (ticket: Ticket, applyBarberSelectionToDay = false) => {
    if (!correctionAppointment) return
    const date = getMexicoDateKey(correctionAppointment.inicio)
    if (!date) throw new Error('No se pudo determinar la fecha de la cita.')
    await addTicket(date, ticket, applyBarberSelectionToDay)
    setCorrectionAppointment(null)
    await load()
    await loadCitas(citasPage)
  }

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const p = await getCliente(telefono)
      setPerfil(p)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telefono])

  const handleBan = async (motivo: string) => {
    setBusy(true)
    setActionError('')
    try {
      await banearCliente(telefono, motivo)
      setShowBanModal(false)
      await load()
    } catch (e) {
      setActionError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleUnban = async () => {
    setBusy(true)
    setActionError('')
    try {
      await desbanearCliente(telefono)
      setShowUnbanModal(false)
      await load()
    } catch (e) {
      setActionError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAdjustInasistencias = async (inasistencias: number, motivo: string) => {
    setNoShowAdjustBusy(true)
    setActionError('')
    setActionNotice('')
    try {
      const result = await ajustarInasistencias(telefono, inasistencias, motivo)
      setShowNoShowAdjustModal(false)
      setActionNotice(result.notificationSyncPending
        ? `${result.mensaje} La sincronización de notificaciones quedó pendiente.`
        : result.mensaje)
      await load()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'No se pudo ajustar el contador de inasistencias.')
    } finally {
      setNoShowAdjustBusy(false)
    }
  }

  if (loading && !perfil) {
    return (
      <div className="bg-zinc-50 min-h-full flex items-center justify-center">
        <p className="text-zinc-500 font-medium">Cargando perfil...</p>
      </div>
    )
  }

  if (error && !perfil) {
    return (
      <div className="bg-zinc-50 min-h-full p-4 sm:p-6">
        <button onClick={onBack} className="flex items-center gap-2 text-zinc-700 font-bold mb-6">
          <ArrowLeft className="w-5 h-5" /> Volver
        </button>
        <p className="text-red-600 font-bold bg-red-50 p-4 rounded-xl">{error}</p>
      </div>
    )
  }

  if (!perfil) return null

  if (showChat) {
    return (
      <ClientChat
        telefono={perfil.telefono}
        nombre={perfil.nombre || ''}
        backLabel="Perfil"
        onBack={() => setShowChat(false)}
      />
    )
  }

  const esBaneado = perfil.estado === 'baneado'
  const citasInasistenciaRecientes = perfil.citas_recientes.filter((cita) => cita.status_cita === 'inasistencia')

  if (showCitas) {
    return (
      <div className="bg-zinc-50 min-h-full pb-4">
        <div className="border-b border-zinc-200 bg-white px-4 py-4 sm:px-6 sm:py-6">
          <button onClick={() => setShowCitas(false)} className="flex items-center gap-2 text-zinc-700 font-bold mb-4">
            <ArrowLeft className="w-5 h-5" /> Perfil
          </button>
          <h1 className="text-lg font-bold text-zinc-900 sm:text-2xl">Citas de {perfil.nombre || perfil.telefono}</h1>
        </div>

        <div className="px-6 pt-6">
          {citasError && (
            <p className="text-sm text-red-600 font-bold bg-red-50 p-3 rounded-xl mb-4">{citasError}</p>
          )}
          {citasSuccess && (
            <p role="status" className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800">
              {citasSuccess}
            </p>
          )}
          {citasLoading ? (
            <p className="text-sm text-zinc-500 font-medium py-6">Cargando citas...</p>
          ) : citas.length === 0 ? (
            <p className="text-sm text-zinc-400 font-medium py-6">Este cliente no tiene citas.</p>
          ) : (
            <>
              <div className="space-y-2">
                {citas.map((c) => (
                  <div key={c.id} className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-bold text-zinc-900 text-sm">{formatDateTime(c.inicio)}</p>
                        <p className="text-xs text-zinc-500 font-medium mt-0.5">
                          {formatDateTime(c.fin)} · Cita #{c.id}
                        </p>
                      </div>
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border shrink-0 ${statusColor[c.status_cita] || ''}`}>
                        {statusLabel[c.status_cita] || c.status_cita}
                      </span>
                    </div>
                    {c.visit_ticket?.items?.length ? (
                      <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-700">
                        <p><span className="font-semibold">Servicios:</span> {c.visit_ticket.items.map((item) =>
                          `${item.quantity} × ${SERVICES_LIST.find((service) => service.id === item.serviceId)?.name || item.serviceId}`
                        ).join(', ')}</p>
                        <p className="mt-1"><span className="font-semibold">Participaron:</span> {getTicketBarbers(
                          c.visit_ticket, getMexicoDateKey(c.inicio)
                        ).join(', ')}</p>
                      </div>
                    ) : null}
                    {c.status_cita === 'inasistencia' && (
                      <button
                        type="button"
                        onClick={() => setCorrectionAppointment(c)}
                        className="mt-3 w-full rounded-xl bg-zinc-900 px-3 py-2.5 text-xs font-bold text-white hover:bg-zinc-800"
                      >
                        Registrar visita y corregir inasistencia
                      </button>
                    )}
                    {c.status_cita === 'pendiente'
                      && Date.now() < new Date(c.inicio).getTime() + 2 * 60 * 60 * 1000 && (
                      <button
                        type="button"
                        onClick={() => setCitaToCancel(c)}
                        disabled={cancelBusy}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <CalendarX className="h-4 w-4" /> Cancelar cita
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {citasTotalPages > 1 && (
                <div className="flex items-center justify-between mt-6">
                  <button
                    onClick={() => loadCitas(citasPage - 1)}
                    disabled={citasPage <= 1 || citasLoading}
                    className="flex items-center gap-1 px-3 py-2 bg-white border border-zinc-200 rounded-xl text-sm font-bold text-zinc-700 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" /> Anterior
                  </button>
                  <span className="text-sm font-bold text-zinc-500">
                    Página {citasPage} de {citasTotalPages}
                  </span>
                  <button
                    onClick={() => loadCitas(citasPage + 1)}
                    disabled={citasPage >= citasTotalPages || citasLoading}
                    className="flex items-center gap-1 px-3 py-2 bg-white border border-zinc-200 rounded-xl text-sm font-bold text-zinc-700 disabled:opacity-40"
                  >
                    Siguiente <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        {correctionAppointment && (
          <CrearTicketModal
            appointment={correctionAppointment}
            defaultDate={getMexicoDateKey(correctionAppointment.inicio)}
            defaultBarbers={getRecord(getMexicoDateKey(correctionAppointment.inicio))?.barberSelectionDefault}
            onClose={() => setCorrectionAppointment(null)}
            onSave={handleCorrectNoShow}
          />
        )}
        {citaToCancel && (
          <ConfirmModal
            title="Confirmar cancelación"
            description={`¿Cancelar la cita de ${perfil.nombre || 'este cliente'} del ${formatDateTime(citaToCancel.inicio)}? Se quitará su evento de Google Calendar y quedará cancelada en el historial.`}
            confirmLabel="Sí, cancelar cita"
            busy={cancelBusy}
            onClose={() => setCitaToCancel(null)}
            onConfirm={handleCancelAppointment}
          />
        )}
      </div>
    )
  }

  return (
    <div className="bg-zinc-50 min-h-full pb-4">
      {/* Header */}
      <div className="border-b border-zinc-200 bg-white px-4 py-4 sm:px-6 sm:py-6">
        <button onClick={onBack} className="flex items-center gap-2 text-zinc-700 font-bold mb-4">
          <ArrowLeft className="w-5 h-5" /> Clientes
        </button>

        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white sm:h-14 sm:w-14">
            <User className="h-5 w-5 sm:h-7 sm:w-7" />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="break-words text-lg font-bold text-zinc-900 sm:text-2xl">{perfil.nombre || 'Sin nombre'}</h1>
            <p className="text-sm font-medium text-zinc-500 flex items-center gap-1 mt-1">
              <Phone className="w-3.5 h-3.5" /> {perfil.telefono}
            </p>
          </div>
          <span
            className={`text-xs font-bold px-3 py-1.5 rounded-full border ${
              esBaneado ? 'bg-red-50 text-red-700 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {esBaneado ? 'Baneado' : 'Activo'}
          </span>
        </div>

        {perfil.fecha_creacion && (
          <p className="text-xs text-zinc-500 font-medium mt-3">
            Cliente desde: {formatDateFull(perfil.fecha_creacion)}
          </p>
        )}
        <ChatButton telefono={perfil.telefono} onClick={() => setShowChat(true)} className="mt-4 w-full" />
      </div>

      {actionError && (
        <div className="px-6 py-3">
          <p className="text-sm text-red-600 font-bold bg-red-50 p-3 rounded-xl">{actionError}</p>
        </div>
      )}
      {actionNotice && (
        <div className="px-6 py-3">
          <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800">{actionNotice}</p>
        </div>
      )}

      {/* Cards de estadísticas */}
      <div className="px-6 pt-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="bg-white border border-zinc-200 rounded-2xl p-4 text-center shadow-sm">
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Citas</p>
            <p className="text-3xl font-bold text-zinc-900 mt-1">{perfil.stats.total}</p>
          </div>
          <div className="bg-white border border-zinc-200 rounded-2xl p-4 text-center shadow-sm">
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Visitas</p>
            <p className="text-3xl font-bold text-zinc-900 mt-1">{perfil.stats.finalizadas}</p>
          </div>
          <div className="bg-white border border-zinc-200 rounded-2xl p-4 text-center shadow-sm">
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Inasist.</p>
            <p className="text-3xl font-bold text-red-600 mt-1">{perfil.inasistencias || 0}</p>
            <button type="button" onClick={() => setShowNoShowAdjustModal(true)}
              className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-zinc-700 hover:bg-zinc-100">
              <Pencil className="h-3 w-3" /> Ajustar
            </button>
          </div>
          <div className="bg-white border border-zinc-200 rounded-2xl p-4 text-center shadow-sm">
            <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider">Activas</p>
            <p className="text-3xl font-bold text-zinc-900 mt-1">{perfil.citas_activas || 0}</p>
          </div>
        </div>
        <p className="mt-3 text-xs font-medium text-zinc-500">
          El bloqueo automático se aplica al registrar la segunda inasistencia.
        </p>
      </div>

      {citasInasistenciaRecientes.length > 0 && (
        <section className="px-6 pt-5">
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="text-sm font-bold text-amber-900">Inasistencias</h2>
            <div className="mt-3 space-y-2">
              {citasInasistenciaRecientes.map((cita) => (
                <button
                  key={cita.id}
                  type="button"
                  onClick={() => setCorrectionAppointment(cita)}
                  className="w-full rounded-xl bg-zinc-900 px-3 py-2.5 text-left text-xs font-bold text-white hover:bg-zinc-800"
                >
                  Registrar visita · {formatDateTime(cita.inicio)}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {(perfil.apelaciones_inasistencia || []).length > 0 && (
        <section className="px-6 pt-5">
          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
            <h2 className="text-sm font-bold text-blue-950">Apelaciones de inasistencia</h2>
            <div className="mt-3 space-y-3">
              {(perfil.apelaciones_inasistencia || []).map((appeal) => (
                <article key={appeal.id} className="rounded-xl bg-white p-3 text-sm text-zinc-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-zinc-900">Cita #{appeal.cita_id}{appeal.cita_inicio ? ` · ${formatDateTime(appeal.cita_inicio)}` : ''}</p>
                    <span className="rounded-lg bg-blue-100 px-2 py-1 text-[11px] font-bold text-blue-900">
                      {appeal.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                   <p className="mt-2 whitespace-pre-wrap">{appeal.justificacion}</p>
                   <p className="mt-2 text-[11px] text-zinc-400">Recibida: {formatDateTime(appeal.created_at)}</p>
                   <p className="mt-1 text-[11px] font-semibold text-zinc-500">
                     {appeal.report_sent_at
                       ? `Reporte enviado: ${formatDateTime(appeal.report_sent_at)}`
                       : appeal.report_status === 'sending'
                         ? 'Envío en curso o pendiente de verificación'
                         : appeal.report_status === 'failed'
                           ? `No se pudo confirmar el envío: ${appeal.report_error || 'requiere revisión del equipo'}`
                           : 'Reporte pendiente de envío'}
                   </p>
                  {appeal.resolution && <p className="mt-2 font-medium">Resolución: {appeal.resolution}</p>}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Próxima cita */}
      {perfil.proxima_cita && (
        <div className="px-6 pt-6">
          <div className="bg-zinc-900 rounded-2xl p-5 text-white shadow-sm flex items-center gap-3">
            <Calendar className="w-5 h-5 shrink-0" />
            <div>
              <p className="text-xs font-medium opacity-70">PRÓXIMA CITA</p>
              <p className="font-bold mt-0.5">{formatDateTime(perfil.proxima_cita.inicio)}</p>
            </div>
          </div>
        </div>
      )}

      {/* Acciones */}
      <div className="px-6 pt-6">
        <h3 className="text-xs font-bold text-zinc-600 uppercase tracking-wider mb-3">Acciones</h3>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => setShowBanModal(true)}
            disabled={esBaneado}
            className="px-4 py-3 bg-red-600 hover:bg-red-700 disabled:bg-zinc-300 text-white font-bold rounded-2xl transition-all text-sm flex items-center justify-center gap-2"
          >
            <Ban className="w-4 h-4" /> Banear
          </button>
          <button
            onClick={() => setShowUnbanModal(true)}
            disabled={!esBaneado}
            className="px-4 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-zinc-300 text-white font-bold rounded-2xl transition-all text-sm flex items-center justify-center gap-2"
          >
            <UserCheck className="w-4 h-4" /> Desbanear
          </button>
          <button
            onClick={openCitas}
            className="px-4 py-3 bg-white border-2 border-zinc-200 text-zinc-900 font-bold rounded-2xl hover:border-zinc-900 transition-all text-sm flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" /> Ver citas
          </button>
        </div>
      </div>

      {/* Historial de eventos */}
      <div className="px-6 pt-6">
        <h3 className="text-xs font-bold text-zinc-600 uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <History className="w-4 h-4" /> Historial de comportamiento
        </h3>
        {perfil.historial_eventos.length === 0 ? (
          <p className="text-sm text-zinc-400 font-medium py-4">Sin eventos registrados.</p>
        ) : (
          <div className="space-y-3">
            {perfil.historial_eventos.map((ev) => {
              const meta = eventoMeta(ev)
              return (
                <div key={`${ev.tipo}-${ev.id}`} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <div className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${meta.color}`}>
                      {meta.icon}
                    </div>
                    <div className="w-px flex-1 bg-zinc-200" />
                  </div>
                  <div className="flex-1 pb-3">
                    <p className="font-bold text-zinc-900 text-sm">{meta.label}</p>
                    <p className="text-xs text-zinc-500 font-medium">{formatDateTime(ev.created_at)}</p>
                    {meta.motivo && <p className="text-sm text-zinc-600 mt-1">{meta.motivo}</p>}
                    {ev.admin_user && (
                      <p className="text-[11px] text-zinc-400 font-medium mt-1">Registrado por: {ev.admin_user}</p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Citas recientes */}
      <div className="px-6 pt-4">
        <h3 className="text-xs font-bold text-zinc-600 uppercase tracking-wider mb-3">Citas recientes</h3>
        {perfil.citas_recientes.length === 0 ? (
          <p className="text-sm text-zinc-400 font-medium py-2">Sin citas.</p>
        ) : (
          <div className="space-y-2">
            {perfil.citas_recientes.map((c) => (
                <div key={c.id} className="bg-white border border-zinc-200 rounded-2xl p-4 flex items-center justify-between shadow-sm">
                  <div>
                    <p className="font-bold text-zinc-900 text-sm">{formatDateTime(c.inicio)}</p>
                    <p className="text-xs text-zinc-500 font-medium mt-0.5">Cita #{c.id}</p>
                    {c.visit_ticket?.items?.length ? (
                      <div className="mt-2 text-xs text-zinc-600">
                        <p>Servicios: {c.visit_ticket.items.map((item) =>
                          `${item.quantity} × ${SERVICES_LIST.find((service) => service.id === item.serviceId)?.name || item.serviceId}`
                        ).join(', ')}</p>
                        <p className="mt-1">Participaron: {getTicketBarbers(
                          c.visit_ticket, getMexicoDateKey(c.inicio)
                        ).join(', ')}</p>
                      </div>
                    ) : null}
                  </div>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${statusColor[c.status_cita] || ''}`}>
                  {statusLabel[c.status_cita] || c.status_cita}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modales */}
      {correctionAppointment && (
        <CrearTicketModal
          appointment={correctionAppointment}
          defaultDate={getMexicoDateKey(correctionAppointment.inicio)}
          defaultBarbers={getRecord(getMexicoDateKey(correctionAppointment.inicio))?.barberSelectionDefault}
          onClose={() => setCorrectionAppointment(null)}
          onSave={handleCorrectNoShow}
        />
      )}
      {showBanModal && (
        <ConfirmModal
          title="Banear cliente"
          description="Al banear, el cliente NO podrá crear nuevas citas (la lógica del backend lo impide). ¿Deseas continuar?"
          confirmLabel="Banear"
          busy={busy}
          showMotivo
          motivoLabel="Motivo del baneo (opcional)"
          onClose={() => setShowBanModal(false)}
          onConfirm={handleBan}
        />
      )}
      {showUnbanModal && (
        <ConfirmModal
          title="Desbanear cliente"
          description="Restaurará el estado del cliente a Activo y volverá a poder crear citas. ¿Deseas continuar?"
          confirmLabel="Desbanear"
          busy={busy}
          onClose={() => setShowUnbanModal(false)}
          onConfirm={handleUnban}
        />
      )}
      {showNoShowAdjustModal && (
        <AjustarInasistenciasModal
          current={perfil.inasistencias || 0}
          busy={noShowAdjustBusy}
          onClose={() => setShowNoShowAdjustModal(false)}
          onSave={handleAdjustInasistencias}
        />
      )}
    </div>
  )
}
