import React from 'react'
import { MessageCircle } from 'lucide-react'
import { useChatAttention } from '../../context/ChatAttentionContext'

interface ChatButtonProps {
  telefono: string
  onClick: () => void
  className?: string
}

// Botón "Chat" con punto rojo si el cliente pidió un asesor o reportó un problema.
export const ChatButton: React.FC<ChatButtonProps> = ({ telefono, onClick, className = '' }) => {
  const { enabled, attentionFor } = useChatAttention()
  if (!enabled || !telefono) return null
  const attention = attentionFor(telefono)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={attention ? `Abrir chat. ${attention.label}` : 'Abrir chat de WhatsApp'}
      className={`relative inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition-all ${
        attention ? 'bg-zinc-900 text-white hover:bg-zinc-800' : 'border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100'
      } ${className}`}
    >
      <MessageCircle className="h-4 w-4" />
      Chat
      {attention && (
        <>
          <span className="max-w-[10rem] truncate text-xs font-semibold text-red-200">{attention.label}</span>
          <span className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-red-500" aria-hidden="true" />
        </>
      )}
    </button>
  )
}
