import React, { useState, useEffect } from 'react'
import {
  ArrowLeft,
  Calendar,
  CalendarX,
  ChevronRight,
  Clock,
  Phone,
  User,
  CheckCircle2,
} from 'lucide-react'
import { getCita, cancelarCita } from '../../utils/adminApi'
import { CitaAdmin } from '../../types'
import { formatDateFull, formatTime, getMexicoDateKey } from '../../utils/formatting'
import { ConfirmModal } from '../Modals/ConfirmModal'
import { getTicketBarbers, SERVICES_LIST } from '../../utils/calculations'
import { esAdmin } from '../../utils/adminAuth'

interface CitaDetailProps {
  cita: CitaAdmin
  onBack: () => void
  onOpenClient: (telefono: string, nombre: string) => void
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

export const CitaDetail: React.FC<CitaDetailProps> = ({ cita: initialCita, onBack, onOpenClient }) => {
  const admin = esAdmin()
  const [cita, setCita] = useState<CitaAdmin>(initialCita)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)

  useEffect(() => {
    getCita(initialCita.id)
      .then(setCita)
      .catch((e) => setError((e as Error).message))
  }, [initialCita.id])

  const handleCancelar = async () => {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const res = await cancelarCita(cita.id)
      setShowCancelConfirm(false)
      setSuccess(
        res.calendario.eliminado
          ? 'Cita cancelada. Se eliminó el evento de Google Calendar y el registro quedó marcado como cancelado.'
          : 'Cita cancelada. No se encontró el evento en Google Calendar; el registro quedó conservado como cancelado.'
      )
      const updated = await getCita(cita.id)
      setCita(updated)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
      <div className="bg-zinc-50 min-h-full pb-4">
      <div className="px-6 pt-6 pb-4 border-b border-zinc-200 bg-white">
        <button onClick={onBack} className="flex items-center gap-2 text-zinc-700 font-bold mb-4">
          <ArrowLeft className="w-5 h-5" /> Citas
        </button>
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-zinc-900">Detalle de cita</h1>
          <span className={`text-xs font-bold px-3 py-1.5 rounded-full border ${statusColor[cita.status_cita] || ''}`}>
            {statusLabel[cita.status_cita] || cita.status_cita}
          </span>
        </div>
      </div>

      {error && (
        <div className="px-6 py-3">
          <p className="text-sm text-red-600 font-bold bg-red-50 p-3 rounded-xl">{error}</p>
        </div>
      )}
      {success && (
        <div className="px-6 py-3">
          <p className="text-sm text-emerald-700 font-bold bg-emerald-50 p-3 rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {success}
          </p>
        </div>
      )}

      <div className="px-6 pt-6">
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-3">Cliente</h3>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-zinc-900 text-white flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              {admin ? (
                <button
                  onClick={() => onOpenClient(cita.cliente_telefono || '', cita.cliente_nombre || '')}
                  className="w-full flex items-center gap-1 text-left group"
                >
                  <span className="font-bold text-zinc-900 underline decoration-dotted underline-offset-4 group-hover:text-black">
                    {cita.cliente_nombre || 'Sin nombre'}
                  </span>
                  <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0 group-hover:text-zinc-700" />
                </button>
              ) : (
                <span className="font-bold text-zinc-900">
                  {cita.cliente_nombre || 'Sin nombre'}
                </span>
              )}
              {admin && cita.cliente_telefono && (
                <p className="text-sm text-zinc-500 font-medium flex items-center gap-1 mt-0.5">
                  <Phone className="w-3.5 h-3.5" /> {cita.cliente_telefono}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Cita */}
      <div className="px-6 pt-4">
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-3">Cita</h3>
          <div className="space-y-2 text-sm font-medium">
            <div className="flex justify-between">
              <span className="text-zinc-600 flex items-center gap-1.5">
                <Calendar className="w-4 h-4" /> Fecha
              </span>
              <span className="font-bold text-zinc-900">{formatDateFull(cita.inicio)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600 flex items-center gap-1.5">
                <Clock className="w-4 h-4" /> Hora
              </span>
              <span className="font-bold text-zinc-900">{formatTime(cita.inicio)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Estado</span>
              <span className="font-bold text-zinc-900">{statusLabel[cita.status_cita] || cita.status_cita}</span>
            </div>
          </div>
        </div>
      </div>

      {cita.visit_ticket?.items?.length ? (
        <div className="px-6 pt-4">
          <div className="bg-white border border-zinc-200 rounded-2xl p-5 shadow-sm">
            <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-3">Visita registrada</h3>
            <p className="text-sm text-zinc-800">
              <span className="font-semibold">Servicios:</span> {cita.visit_ticket.items.map((item) =>
                `${item.quantity} × ${SERVICES_LIST.find((service) => service.id === item.serviceId)?.name || item.serviceId}`
              ).join(', ')}
            </p>
            <p className="mt-2 text-sm text-zinc-800">
              <span className="font-semibold">Participaron:</span> {getTicketBarbers(
                cita.visit_ticket, getMexicoDateKey(cita.inicio)
              ).join(', ')}
            </p>
          </div>
        </div>
      ) : null}

      {/* Acciones */}
      <div className="px-6 pt-4">
        <h3 className="text-xs font-bold text-zinc-600 uppercase tracking-wider mb-3">Acciones</h3>
        <div className="space-y-3">
          {cita.status_cita === 'pendiente'
            && Date.now() < new Date(cita.inicio).getTime() + 2 * 60 * 60 * 1000 && (
            <button
              onClick={() => setShowCancelConfirm(true)}
              className="w-full px-4 py-4 bg-zinc-900 hover:bg-zinc-800 text-white font-bold rounded-2xl transition-all flex items-center justify-center gap-2"
            >
              <CalendarX className="w-5 h-5" /> Cancelar cita
            </button>
          )}
        </div>
      </div>

      {showCancelConfirm && (
        <ConfirmModal
          title="Confirmar cancelación"
          description="Al confirmar, se eliminará el evento de Google Calendar y la cita quedará marcada como cancelada en el historial."
          confirmLabel="Cancelar cita"
          busy={busy}
          onClose={() => setShowCancelConfirm(false)}
          onConfirm={handleCancelar}
        />
      )}

    </div>
  )
}
