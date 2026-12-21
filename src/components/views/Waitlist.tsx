import React, { useState, useEffect, useCallback } from 'react'
import { Users, Phone, CalendarClock, UserRound } from 'lucide-react'
import { getWaitlist, WaitlistDia } from '../../utils/adminApi'
import { esAdmin } from '../../utils/adminAuth'

const statusLabel: Record<string, string> = {
  waiting: 'En espera',
  notified: 'Notificado',
  fulfilled: 'Agendó',
  booked_other: 'Ya tenía cita',
  cancelled: 'Retirado',
  expired: 'Expirado',
}

const statusColor: Record<string, string> = {
  waiting: 'bg-amber-50 text-amber-700 border-amber-200',
  notified: 'bg-blue-50 text-blue-700 border-blue-200',
  fulfilled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  booked_other: 'bg-violet-50 text-violet-700 border-violet-200',
  cancelled: 'bg-zinc-100 text-zinc-500 border-zinc-200',
  expired: 'bg-zinc-100 text-zinc-500 border-zinc-200',
}

const WaitlistClientRow: React.FC<{ cliente: WaitlistDia['clients'][number]; turno: number }> = ({ cliente, turno }) => {
  const admin = esAdmin()
  const offers = cliente.offered_times || []
  const statusText = statusLabel[cliente.status] || cliente.status
  const currentOfferTime = cliente.status === 'notified'
    ? cliente.offered_time || offers[offers.length - 1]?.time
    : null
  const bookedTime = cliente.status === 'fulfilled' || cliente.agendo === true
    ? cliente.offered_time
    : null

  const offerOutcome = (offer: WaitlistDia['clients'][number]['offered_times'][number]) => {
    if (offer.customerResponse === 'booked') return '· agendó'
    if (offer.customerResponse === 'wait_other') return '· esperó otro'
    if (offer.customerResponse === 'slot_taken') return '· ya ocupado'
    if (offer.customerResponse === 'left_waitlist') return '· salió de la cola'
    if (offer.deliveryStatus === 'accepted') return '· notificado'
    if (offer.deliveryStatus === 'send_unconfirmed') return '· envío sin confirmar'
    if (offer.deliveryStatus === 'id_link_failed') return '· vínculo fallido'
    return '· pendiente'
  }

  return (
    <div className="grid min-h-16 grid-cols-[2.25rem_minmax(0,1fr)] items-start gap-3 rounded-2xl border border-zinc-200 bg-white px-2 py-3 sm:px-3">
      <div className="rounded-xl flex h-9 w-9 items-center justify-center bg-zinc-900 text-white">
        {admin ? <Phone className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}
      </div>
      <div className="min-w-0">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <p className="min-w-0 break-words text-sm font-semibold text-zinc-900">
            {admin ? cliente.nombre || cliente.telefono : `Turno ${turno}`}
          </p>
          {!(cliente.status === 'fulfilled' && bookedTime) && (
            <span className={`w-fit max-w-full break-words rounded-full border px-2.5 py-1 text-[10px] font-bold ${statusColor[cliente.status] || 'bg-zinc-100 text-zinc-500 border-zinc-200'}`}>
              {statusText}
            </span>
          )}
        </div>
        {admin && cliente.telefono && (
          <p className="mt-1 truncate text-xs font-medium text-zinc-500">{cliente.telefono}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {cliente.agendo === true && cliente.status !== 'fulfilled' && (
            <span className="rounded-full border border-emerald-700 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Agendó</span>
          )}
          {currentOfferTime && (
            <span className="rounded-full border border-zinc-500 px-2.5 py-1 text-[10px] font-bold text-zinc-500">
              Aviso enviado {currentOfferTime}
            </span>
          )}
          {bookedTime && (
            <span className="rounded-full border border-emerald-700 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
              Agendó {bookedTime}
            </span>
          )}
          {offers.length > 0 && (
            <details className="text-xs font-semibold text-zinc-500">
              <summary className="min-h-11 cursor-pointer py-2">Notificaciones ({offers.length})</summary>
              <div className="mt-1 flex flex-wrap gap-1">
                {offers.map((offer, index) => <span key={`${offer.slotKey}-${index}`} className="rounded-lg border-l border-zinc-200 bg-white px-2 py-1">
                  {offer.time} {offerOutcome(offer)}
                </span>)}
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  )
}

export const Waitlist: React.FC = () => {
  const [days, setDays] = useState<WaitlistDia[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await getWaitlist()
      setDays(res.days)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const id = setInterval(() => {
      load()
    }, 30000)
    return () => clearInterval(id)
  }, [load])

  return (
    <div className="flex flex-col">
      <div className="px-4 pt-4 sm:px-5">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-medium text-zinc-500">
          <span>{days.reduce((acc, day) => acc + day.activeCount, 0)} en cola</span>
          <span>{days.reduce((acc, day) => acc + (day.agendados || 0), 0)} agendaron desde la cola</span>
          <span>{days.length} {days.length === 1 ? 'día' : 'días'}</span>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 sm:px-5">
          <p role="alert" className="rounded-xl border-l-4 border-red-600 bg-white p-3 text-sm font-bold text-zinc-900">{error}</p>
        </div>
      )}

      <div className="flex-1 space-y-3 px-4 py-3 pb-4 sm:px-6 sm:py-4">
        {loading && !days.length ? (
              <p role="status" className="py-10 text-center font-medium text-zinc-500">Cargando...</p>
        ) : (
          days.map((day) => {
            const activeClients = day.clients.filter((client) => client.status === 'waiting' || client.status === 'notified')
            const bookedClients = day.clients.filter((client) => client.status === 'fulfilled' || client.agendo === true)
            const historyClients = day.clients.filter((client) =>
              client.status !== 'waiting'
              && client.status !== 'notified'
              && client.status !== 'fulfilled'
              && client.agendo !== true)
            return (
            <div key={day.date} className="rounded-2xl border border-zinc-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl flex h-10 w-10 shrink-0 items-center justify-center bg-zinc-900 text-white">
                    <CalendarClock className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-base font-bold leading-tight text-zinc-900">{day.label}</p>
                    <p className="text-xs font-medium text-zinc-500">{day.dateLabel}</p>
                  </div>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-1 text-xs font-bold ${
                    day.activeCount > 0 || day.agendados || day.count > 0 ? 'border-zinc-900 text-zinc-900' : 'border-zinc-200 text-zinc-500'
                  }`}
                >
                  {day.activeCount > 0 ? `${day.activeCount} en cola` : day.agendados ? 'Sin espera' : day.count > 0 ? 'Con historial' : 'Sin actividad'}
                </span>
              </div>
              {activeClients.length === 0 ? (
                <div className="flex items-center gap-2 py-3">
                  <Users className="h-4 w-4 text-zinc-500" />
                  <p className="text-sm font-medium text-zinc-500">Sin clientes en espera</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {activeClients.map((cliente) => <WaitlistClientRow key={cliente.id} cliente={cliente} turno={day.clients.indexOf(cliente) + 1} />)}
                </div>
              )}
              {bookedClients.length > 0 && (
                <section className="mt-3 rounded-2xl border-t-2 border-emerald-700 bg-zinc-100 p-3 sm:p-4"
                  aria-label="Citas agendadas desde la lista de espera">
                  <h3 className="mb-2 text-sm font-bold text-emerald-700">
                    Agendaron desde la lista de espera ({bookedClients.length})
                  </h3>
                  <div className="space-y-2">
                    {bookedClients.map((cliente) => <WaitlistClientRow key={cliente.id} cliente={cliente} turno={day.clients.indexOf(cliente) + 1} />)}
                  </div>
                </section>
              )}
              {historyClients.length > 0 && (
                <details className="mt-3 border-t border-zinc-200 pt-3">
                  <summary className="min-h-11 cursor-pointer py-2 text-xs font-semibold text-zinc-500">
                    Historial ({historyClients.length})
                  </summary>
                  <div className="mt-2 space-y-2">
                    {historyClients.map((cliente) => <WaitlistClientRow key={cliente.id} cliente={cliente} turno={day.clients.indexOf(cliente) + 1} />)}
                  </div>
                </details>
              )}
            </div>
            )
          })
        )}
      </div>
    </div>
  )
}
