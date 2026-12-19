import React from 'react'
import type { Tono } from '../../utils/botFallos'

const TONO_CLASES: Record<Tono, string> = {
  rojo: 'bg-red-50 text-red-700 border-red-200',
  ambar: 'bg-amber-50 text-amber-800 border-amber-200',
  verde: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  gris: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  oscuro: 'bg-zinc-900 text-white border-zinc-900',
}

export const Badge: React.FC<{ tono: Tono; children: React.ReactNode }> = ({ tono, children }) => (
  <span className={`inline-flex min-h-7 items-center rounded-full border px-2.5 text-[11px] font-bold ${TONO_CLASES[tono]}`}>{children}</span>
)
