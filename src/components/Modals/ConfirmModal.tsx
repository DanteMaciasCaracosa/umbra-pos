import React, { useState } from 'react'

interface ConfirmModalProps {
  title: string
  description: string
  confirmLabel: string
  busy: boolean
  showMotivo?: boolean
  motivoLabel?: string
  onClose: () => void
  onConfirm: (motivo: string) => void
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  description,
  confirmLabel,
  busy,
  showMotivo,
  motivoLabel,
  onClose,
  onConfirm,
}) => {
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')

  const handleConfirm = () => {
    if (showMotivo) {
      const text = motivo.trim()
      if (!text) {
        setError('El motivo es obligatorio.')
        return
      }
      if (text.length < 5) {
        setError('El motivo debe tener al menos 5 caracteres.')
        return
      }
    }
    setError('')
    onConfirm(motivo.trim())
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[9999] p-4">
      <div className="bg-white rounded-3xl p-8 w-full max-w-sm space-y-6 border border-zinc-200 shadow-[0_20px_60px_rgba(0,0,0,0.12)]">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-zinc-900">{title}</h2>
          <p className="text-sm text-zinc-600 mt-3">{description}</p>
        </div>

        {showMotivo && (
          <div>
            <label className="block font-bold text-zinc-900 mb-2 text-sm">
              {motivoLabel || 'MOTIVO'}
            </label>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              placeholder="Escribe el motivo..."
              className="w-full px-4 py-3 bg-zinc-50 border border-zinc-300 rounded-2xl text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 font-semibold resize-none"
            />
            {error && <p className="text-red-600 text-sm font-bold mt-2">{error}</p>}
          </div>
        )}

        <div className="space-y-3">
          <button
            onClick={handleConfirm}
            disabled={busy}
            className="w-full py-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 disabled:bg-zinc-300 text-white font-bold transition-all"
          >
            {busy ? 'Procesando...' : confirmLabel}
          </button>
          <button
            onClick={onClose}
            disabled={busy}
            className="w-full py-4 rounded-2xl bg-zinc-200 hover:bg-zinc-300 text-zinc-900 font-bold transition-all"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}
