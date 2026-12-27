import React, { useCallback, useEffect, useState } from 'react'
import { Clock3, X } from 'lucide-react'
import { BARBERS } from '../../utils/calculations'
import { formatCurrency } from '../../utils/formatting'
import { corregirRetardo, deshacerRetardo, getRetardos, previsualizarRetardo, registrarRetardo, RetardoPreview } from '../../utils/adminApi'
import { BarberId, RetardoBarbero } from '../../types'
import { esAdmin } from '../../utils/adminAuth'
import { usePos } from '../../context/PosContext'
import { canViewRecordDate } from '../../utils/historyAccess'

const formatDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('es-MX', {
  timeZone: 'America/Mexico_City', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
})

const formatRegisteredAt = (value: string) => new Date(value).toLocaleString('es-MX', {
  timeZone: 'America/Mexico_City', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

export const RetardosPanel: React.FC<{ onSaved?: () => void }> = ({ onSaved }) => {
  const { currentDate, refrescarCaja, versionCaja } = usePos()
  const [history, setHistory] = useState<RetardoBarbero[]>([])
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<'barber' | 'time' | 'confirm'>('barber')
  const [barberId, setBarberId] = useState<BarberId | ''>('')
  const [arrivalTime, setArrivalTime] = useState('')
  const [preview, setPreview] = useState<RetardoPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingVoid, setPendingVoid] = useState<RetardoBarbero | null>(null)
  const [editingRetardo, setEditingRetardo] = useState<RetardoBarbero | null>(null)
  const [voidBusy, setVoidBusy] = useState(false)
  const admin = esAdmin()
  const visibleHistory = history.filter((item) => (
    canViewRecordDate(item.attendanceDate, admin, currentDate)
  ))

  const refreshHistory = useCallback(async () => {
    try {
      const result = await getRetardos()
      setHistory(result.data)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el historial de retardos.')
    } finally {
      setLoadingHistory(false)
    }
  }, [])

  useEffect(() => { void refreshHistory() }, [refreshHistory, versionCaja])

  const reset = () => {
    setOpen(false)
    setStep('barber')
    setBarberId('')
    setArrivalTime('')
    setPreview(null)
    setEditingRetardo(null)
    setError('')
  }

  const calculate = async () => {
    if (!barberId || !arrivalTime) return
    setBusy(true)
    setError('')
    try {
      const result = await previsualizarRetardo(
        barberId, arrivalTime, editingRetardo?.attendanceDate, editingRetardo?.id,
      )
      setPreview(result)
      if (result.alreadyRegistered) {
        setError('Ya existe un retardo registrado para este barbero hoy.')
      } else if (!result.eligible) {
        setNotice(result.message)
      } else {
        setNotice('')
        setStep('confirm')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo calcular el descuento.')
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    if (!barberId || !arrivalTime || !preview?.eligible || preview.alreadyRegistered) return
    setBusy(true)
    setError('')
    try {
      const result = editingRetardo
        ? await corregirRetardo(editingRetardo.id, arrivalTime)
        : await registrarRetardo(barberId, arrivalTime)
      setHistory((current) => [result.retardo, ...current.filter((item) => item.id !== result.retardo.id)])
      setNotice(editingRetardo
        ? `Retardo corregido: ${barberId}, ${arrivalTime}, nuevo descuento ${formatCurrency(result.retardo.deductionAmount)}.`
        : `Retardo registrado: ${barberId}, ${arrivalTime}, descuento ${formatCurrency(result.retardo.deductionAmount)}.`)
      void refrescarCaja().catch(() => undefined)
      onSaved?.()
      reset()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el retardo.')
    } finally {
      setBusy(false)
    }
  }

  const undoTardiness = async () => {
    if (!pendingVoid) return
    setVoidBusy(true)
    setError('')
    try {
      const result = await deshacerRetardo(pendingVoid.id)
      setHistory((current) => current.map((item) => item.id === pendingVoid.id
        ? { ...item, voidedAt: result.voidedAt, voidedBy: result.voidedBy, voidReason: 'Registro deshecho desde el POS' }
        : item))
      setNotice(`Retardo de ${pendingVoid.barberId} deshecho; sus pagos se recalcularon.`)
      setPendingVoid(null)
      void refrescarCaja().catch(() => undefined)
      onSaved?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo deshacer el retardo.')
    } finally {
      setVoidBusy(false)
    }
  }

  const editTardiness = (item: RetardoBarbero) => {
    setError('')
    setNotice('')
    setEditingRetardo(item)
    setBarberId(item.barberId)
    setArrivalTime(item.arrivalTime)
    setPreview(null)
    setStep('time')
    setOpen(true)
  }

  return (
    <section className="px-6 pb-8">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-bold text-zinc-900">Retardos de barberos</h3>
          {!admin && (
            <p className="mt-1 text-xs text-zinc-500">Se muestran hoy y los retardos de los 7 días anteriores.</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => { setNotice(''); setError(''); setOpen(true); setStep('barber') }}
          className="shrink-0 px-4 py-2.5 rounded-xl bg-zinc-900 text-white text-sm font-bold"
        >
          <span className="inline-flex items-center gap-2"><Clock3 className="w-4 h-4" /> Registrar</span>
        </button>
      </div>

      {notice && <p role="status" className="mb-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && !open && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        {loadingHistory ? (
          <p className="px-4 py-5 text-sm text-zinc-500">Cargando historial…</p>
        ) : visibleHistory.length === 0 ? (
          <p className="px-4 py-5 text-sm text-zinc-500">
            {admin ? 'No hay retardos registrados.' : 'No hay retardos en los últimos 7 días.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Barbero</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Llegó</th>
                  <th className="px-4 py-3 text-right">Descuento</th>
                  <th className="px-4 py-3">Registrado</th>
                  <th className="px-4 py-3">Por</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {visibleHistory.map((item) => (
                  <tr key={item.id} className={item.voidedAt ? 'opacity-60' : ''}>
                    <td className="px-4 py-3 font-semibold text-zinc-900">{item.barberId}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(item.attendanceDate)}</td>
                    <td className="px-4 py-3">
                      <span>{item.arrivalTime}</span>
                      {!!item.editHistory?.length && (
                        <details className="mt-1 text-[11px] text-zinc-500">
                          <summary className="cursor-pointer font-semibold">Corregido {item.editHistory.length} {item.editHistory.length === 1 ? 'vez' : 'veces'}</summary>
                          <div className="mt-1 space-y-1">
                            {item.editHistory.map((edit, index) => (
                              <p key={`${edit.editedAt}-${index}`}>
                                Antes: {edit.previous.arrivalTime} · {formatCurrency(edit.previous.deductionAmount)} · {formatRegisteredAt(edit.editedAt)}
                              </p>
                            ))}
                          </div>
                        </details>
                      )}
                    </td>
                    <td className={`px-4 py-3 text-right font-bold ${item.voidedAt ? 'text-zinc-400 line-through' : 'text-red-600'}`}>-{formatCurrency(item.deductionAmount)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatRegisteredAt(item.registeredAt)}</td>
                    <td className="px-4 py-3 capitalize">{item.registeredBy}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {item.voidedAt ? (
                        <span className="text-xs font-semibold text-zinc-500">Anulado {formatRegisteredAt(item.voidedAt)}</span>
                      ) : (
                        <div className="flex gap-2">
                          <button type="button" onClick={() => editTardiness(item)}
                            className="rounded-lg bg-zinc-100 px-3 py-2 text-xs font-bold text-zinc-800 hover:bg-zinc-200">
                            Editar
                          </button>
                          <button type="button" onClick={() => { setError(''); setPendingVoid(item) }}
                            className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100">
                            Anular
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h4 className="text-xl font-bold text-zinc-900">{editingRetardo ? 'Corregir retardo' : 'Registrar retardo'}</h4>
              </div>
              <button type="button" onClick={reset} aria-label="Cerrar" className="p-2 rounded-full hover:bg-zinc-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {step === 'barber' && (
              <div className="space-y-2">
                {BARBERS.map((barber) => (
                  <button key={barber} type="button" onClick={() => setBarberId(barber as BarberId)}
                    className={`w-full rounded-xl border-2 p-4 text-left font-semibold ${barberId === barber ? 'border-zinc-900 bg-zinc-50' : 'border-zinc-200'}`}>
                    {barber}
                  </button>
                ))}
              </div>
            )}

            {editingRetardo && (
              <div className="mb-4 rounded-xl bg-zinc-50 p-3 text-sm font-semibold text-zinc-700">
                {editingRetardo.barberId} · {formatDate(editingRetardo.attendanceDate)}
              </div>
            )}

            {step === 'time' && (
              <div>
                <label htmlFor="retardo-arrival-time" className="block text-sm font-semibold text-zinc-700 mb-2">Hora de llegada</label>
                <input id="retardo-arrival-time" type="time" step={60} value={arrivalTime}
                  onChange={(event) => setArrivalTime(event.target.value)}
                  className="w-full rounded-xl border-2 border-zinc-200 px-4 py-3 text-lg font-semibold" />
              </div>
            )}

            {step === 'confirm' && preview && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center">
                <p className="font-semibold text-zinc-900">{barberId} llegó a las {preview.arrivalTime}.</p>
                <p className="text-sm text-zinc-600 mt-1">{formatDate(preview.attendanceDate)}</p>
                <p className="text-3xl font-black text-red-700 mt-4">Se descontarán {formatCurrency(preview.deductionAmount)}.</p>
              </div>
            )}

            {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            {notice && open && <p role="status" className="mt-4 rounded-xl bg-zinc-100 px-4 py-3 text-sm text-zinc-700">{notice}</p>}

            <div className="flex gap-3 mt-6">
              <button type="button" onClick={() => editingRetardo ? reset() : step === 'barber' ? reset() : setStep(step === 'confirm' ? 'time' : 'barber')}
                className="flex-1 rounded-xl bg-zinc-100 py-3 font-bold text-zinc-800">
                {editingRetardo || step === 'barber' ? 'Cancelar' : 'Atrás'}
              </button>
              {editingRetardo ? (
                step === 'time' ? (
                  <button type="button" disabled={!arrivalTime || busy} onClick={() => void calculate()}
                    className="flex-1 rounded-xl bg-zinc-900 py-3 font-bold text-white disabled:opacity-40">
                    {busy ? 'Calculando…' : 'Revisar corrección'}
                  </button>
                ) : (
                  <button type="button" disabled={busy || preview?.alreadyRegistered} onClick={() => void confirm()}
                    className="flex-1 rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-40">
                    {busy ? 'Guardando…' : 'Guardar corrección'}
                  </button>
                )
              ) : step === 'barber' ? (
                <button type="button" disabled={!barberId} onClick={() => setStep('time')}
                  className="flex-1 rounded-xl bg-zinc-900 py-3 font-bold text-white disabled:opacity-40">Continuar</button>
              ) : step === 'time' ? (
                <button type="button" disabled={!arrivalTime || busy} onClick={() => void calculate()}
                  className="flex-1 rounded-xl bg-zinc-900 py-3 font-bold text-white disabled:opacity-40">
                  {busy ? 'Calculando…' : 'Calcular descuento'}
                </button>
              ) : (
                <button type="button" disabled={busy || preview?.alreadyRegistered} onClick={() => void confirm()}
                  className="flex-1 rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-40">
                  {busy ? 'Guardando…' : 'Confirmar retardo'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {pendingVoid && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h4 className="text-xl font-bold text-zinc-900">Deshacer retardo</h4>
              </div>
              <button type="button" onClick={() => setPendingVoid(null)} aria-label="Cerrar" className="rounded-full p-2 hover:bg-zinc-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="rounded-2xl bg-zinc-50 p-4 text-sm text-zinc-700">
              <p className="font-bold text-zinc-900">{pendingVoid.barberId} · {pendingVoid.arrivalTime}</p>
              <p className="mt-1">{formatDate(pendingVoid.attendanceDate)} · {formatCurrency(pendingVoid.deductionAmount)}</p>
            </div>
            {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            <div className="mt-5 flex gap-3">
              <button type="button" disabled={voidBusy} onClick={() => setPendingVoid(null)}
                className="flex-1 rounded-xl bg-zinc-100 py-3 font-bold text-zinc-800">Cancelar</button>
              <button type="button" disabled={voidBusy} onClick={() => void undoTardiness()}
                className="flex-1 rounded-xl bg-red-700 py-3 font-bold text-white disabled:opacity-50">
                {voidBusy ? 'Deshaciendo…' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
