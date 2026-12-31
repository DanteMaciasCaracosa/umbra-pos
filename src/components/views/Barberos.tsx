import React, { useMemo } from 'react'
import { Scissors } from 'lucide-react'
import { usePos } from '../../context/PosContext'
import { formatCleaningDate, getCleaningRotationWeeks } from '../../utils/cleaningRotation.js'
import type { CleaningAssignment } from '../../utils/cleaningRotation.js'
import { fasesDelDia, nombreBarbero } from '../../utils/equipo'
import { RetardosPanel } from './RetardosPanel'

const formatDate = (date: string) => {
  const formatted = formatCleaningDate(date)
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

const AssignmentCard: React.FC<{ assignment: CleaningAssignment }> = ({ assignment }) => (
  <article className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Barbero</p>
        <h4 className="mt-1 text-lg font-bold text-zinc-900">{nombreBarbero(assignment.barber)}</h4>
      </div>
      <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-800">
        Lote {assignment.lot}
      </span>
    </div>
    <ul className="mt-3 space-y-2 text-sm text-zinc-700">
      {assignment.tasks.map((task) => <li key={task} className="flex gap-2"><span>•</span><span>{task}</span></li>)}
    </ul>
  </article>
)

export const Barberos: React.FC = () => {
  const { currentDate, equipo } = usePos()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- el equipo llega con la caja y cambia el rol
  const weeks = useMemo(() => getCleaningRotationWeeks(currentDate, 3, (fecha) => fasesDelDia(fecha).map((x) => x.id)), [currentDate, equipo])

  return (
    <div className="min-h-full bg-zinc-50 pb-4">
      <header className="border-b border-zinc-200 px-4 py-4 sm:px-6 sm:py-8">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-zinc-900 p-3 text-white"><Scissors className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">Barberos</h1>
          </div>
        </div>
      </header>

      <div className="pt-5">
        <RetardosPanel />
      </div>

      <div className="space-y-5 px-6 pb-6">
        <h2 className="px-1 text-xl font-bold tracking-tight text-zinc-900">Rotación de limpieza</h2>

        {weeks.map((week, index) => (
          <section key={week.mondayDate} className="rounded-3xl border border-zinc-200 bg-zinc-100/70 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-zinc-900">Semana {week.weekNumber} del ciclo</h2>
              {index === 0 && <span className="rounded-full bg-zinc-900 px-3 py-1 text-xs font-bold text-white">Esta semana</span>}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 font-bold text-zinc-800">{formatDate(week.mondayDate)}</h3>
                <div className="space-y-3">
                  {week.monday.map((assignment) => (
                    <AssignmentCard key={assignment.barber} assignment={assignment} />
                  ))}
                </div>
              </div>
              <div>
                <h3 className="mb-2 font-bold text-zinc-800">{formatDate(week.thursdayDate)}</h3>
                <AssignmentCard assignment={week.thursday} />
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
