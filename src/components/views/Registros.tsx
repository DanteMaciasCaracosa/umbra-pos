import React from 'react'
import { Historial } from './Historial'
import { RetardosPanel } from './RetardosPanel'

export const Registros: React.FC = () => (
  <div className="min-h-full bg-zinc-50 pb-4">
    <div className="border-b border-zinc-200 px-6 pb-4 pt-8">
      <h1 className="text-3xl font-bold tracking-tight text-zinc-900">Registros</h1>
    </div>
    <Historial embedded />
    <RetardosPanel />
  </div>
)
