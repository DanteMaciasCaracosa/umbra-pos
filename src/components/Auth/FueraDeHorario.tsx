import React from 'react'
import { Clock3 } from 'lucide-react'
import type { EstadoFueraDeHorario } from '../../utils/gerente'
import { horaDoce } from '../../utils/fechas'
import { formatoHoraMexico } from '../../utils/gerente'

interface FueraDeHorarioProps {
  horario: EstadoFueraDeHorario
  onReintentar: () => void
}

export const FueraDeHorario: React.FC<FueraDeHorarioProps> = ({ horario, onReintentar }) => {
  const reapertura = formatoHoraMexico(horario.reabreEn)

  return (
    <main className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-50 p-5">
      <section
        role="status"
        aria-live="polite"
        className="w-full max-w-md rounded-3xl border-2 border-zinc-900 bg-white px-5 py-8 shadow-sm sm:px-8"
      >
        <div className="rounded-2xl mb-5 flex h-12 w-12 items-center justify-center bg-zinc-900 text-white">
          <Clock3 className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-500">Acceso del gerente</p>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-zinc-950">Fuera de horario</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-700">
          El acceso está disponible todos los días de {horaDoce(horario.abre)} a {horaDoce(horario.cierra)},
          hora de Morelia.
        </p>
        <div className="rounded-xl mt-5 border-l-4 border-amber-500 bg-amber-50 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-950">Vuelve a abrir</p>
          <p className="mt-1 text-base font-bold text-zinc-950">
            {reapertura || `A las ${horaDoce(horario.abre)}, hora de Morelia`}
          </p>
        </div>
        <button
          type="button"
          onClick={onReintentar}
          className="rounded-2xl mt-6 min-h-12 w-full bg-zinc-950 px-4 py-3 text-sm font-bold text-white hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
        >
          Volver al acceso
        </button>
      </section>
    </main>
  )
}
