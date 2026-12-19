import React, { useState } from 'react'

interface AjustarInasistenciasModalProps {
  current: number
  busy: boolean
  onClose: () => void
  onSave: (inasistencias: number, motivo: string) => void | Promise<void>
}

export const AjustarInasistenciasModal: React.FC<AjustarInasistenciasModalProps> = ({
  current, busy, onClose, onSave,
}) => {
  const [value, setValue] = useState(String(current))
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')

  const handleSave = () => {
    const count = Number(value)
    if (!value.trim() || !Number.isInteger(count) || count < 0 || count > 2) {
      setError('Ingresa un número entero entre 0 y 2.')
      return
    }
    const reason = motivo.trim()
    if (reason.length < 5) {
      setError('Explica el motivo del ajuste (mínimo 5 caracteres).')
      return
    }
    setError('')
    void onSave(count, reason)
  }

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="no-show-adjust-title"
        className="w-full max-w-sm space-y-5 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xl">
        <div>
          <h2 id="no-show-adjust-title" className="text-xl font-bold text-zinc-900">
            Ajustar inasistencias
          </h2>
          <p className="mt-2 text-sm text-zinc-600">
            Actual: <strong>{current}</strong>. Este ajuste cambia el contador del cliente, conserva el historial de citas
            y queda registrado con el motivo.
          </p>
        </div>

        <label className="block text-sm font-bold text-zinc-900">
          Número correcto (0–2)
          <input
            autoFocus
            type="number"
            min={0}
            max={2}
            step={1}
            value={value}
            onChange={(event) => {
              const nextValue = event.target.value
              if (nextValue === '' || /^[0-2]$/.test(nextValue)) {
                setValue(nextValue)
                setError('')
              }
            }}
            className="mt-2 w-full rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-3 text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
        </label>

        <label className="block text-sm font-bold text-zinc-900">
          Motivo del ajuste
          <textarea
            rows={3}
            value={motivo}
            onChange={(event) => setMotivo(event.target.value)}
            placeholder="Explica por qué debe cambiar el contador..."
            className="mt-2 w-full resize-none rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-3 text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
        </label>

        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-700">{error}</p>}

        <div className="space-y-2">
          <button type="button" onClick={handleSave} disabled={busy}
            className="w-full rounded-xl bg-zinc-900 py-3 font-bold text-white hover:bg-zinc-800 disabled:opacity-50">
            {busy ? 'Guardando…' : 'Guardar ajuste'}
          </button>
          <button type="button" onClick={onClose} disabled={busy}
            className="w-full rounded-xl bg-zinc-100 py-3 font-bold text-zinc-800 hover:bg-zinc-200 disabled:opacity-50">
            Cancelar
          </button>
        </div>
      </section>
    </div>
  )
}
