import React from 'react'
import { Loader2 } from 'lucide-react'

export const LoadingScreen: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Preparando el punto de venta de UMBRA"
    className="grid min-h-[100dvh] w-full place-items-center overflow-hidden bg-zinc-950 px-6 text-white"
  >
    <div className="relative flex w-full max-w-sm flex-col items-center text-center">
      <div className="absolute -top-24 h-52 w-52 rounded-full bg-white/10 blur-3xl" />
      <img
        src="/logos/Logo-transparente-en-letras-blancas.png"
        alt="UMBRA Barbería"
        className="relative w-56 max-w-[72vw] animate-pulse object-contain sm:w-64"
      />
      <div className="mt-10 flex items-center gap-3 text-sm font-semibold text-zinc-300">
        <Loader2 className="h-5 w-5 animate-spin text-white" aria-hidden="true" />
        <span>Preparando tu espacio</span>
      </div>
      <div className="umbra-loading-track mt-5 h-1.5 w-48 overflow-hidden rounded-full bg-white/10">
        <span className="umbra-loading-sweep block h-full w-1/2 rounded-full bg-white" />
      </div>
      <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
        Punto de venta · UMBRA
      </p>
    </div>
  </div>
)
