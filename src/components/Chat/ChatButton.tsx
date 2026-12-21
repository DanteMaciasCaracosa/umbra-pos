import React from 'react'
import { ChevronRight, MessageCircle } from 'lucide-react'
import { useChatAttention } from '../../context/ChatAttentionContext'

interface ChatButtonProps {
  telefono: string
  onClick: () => void
  className?: string
}

// Acceso al chat de WhatsApp del cliente (solo administrador: recibe el teléfono).
// Se ve como una fila de conversación; si el cliente pidió un asesor o reportó un problema,
// la fila se marca con un punto rojo y el motivo.
export const ChatButton: React.FC<ChatButtonProps> = ({ telefono, onClick, className = '' }) => {
  const { enabled, attentionFor } = useChatAttention()
  if (!enabled || !telefono) return null
  const attention = attentionFor(telefono)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={attention ? `Abrir chat de WhatsApp. ${attention.label}` : 'Abrir chat de WhatsApp'}
      className={`group flex min-h-16 items-center gap-3 rounded-2xl border px-3 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${
        attention ? 'border-red-200 bg-red-50/60 hover:bg-red-50' : 'border-zinc-200 bg-white hover:bg-zinc-50'
      } ${className}`}
    >
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
        <MessageCircle className="h-5 w-5" />
        {attention && (
          <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-red-500" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-zinc-900">Chat de WhatsApp</span>
        <span className={`mt-0.5 block text-xs font-semibold leading-4 ${attention ? 'text-red-700' : 'text-zinc-500'}`}>
          {attention ? attention.label : 'Ver la conversación y responder'}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300 transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}
