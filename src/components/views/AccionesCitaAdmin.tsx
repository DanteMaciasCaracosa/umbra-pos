import React from 'react'
import { ChevronRight, ClipboardCheck, PencilLine, Scissors, Trash2, UserX, XCircle } from 'lucide-react'
import { formatTimeMexico } from '../../utils/fechas'

// Tarjeta «Qué hacer ahora» SOLO para el administrador (19-dic-2026).
// Misma base visual del POS (Plus Jakarta Sans, zinc, esquinas redondeadas), pero con jerarquía clara:
// una acción principal grande y las demás como filas con icono y explicación corta.

interface AccionesCitaAdminProps {
  inicio: string
  statusCita: string
  now: number
  saving: boolean
  visitRegistered: boolean
  canRegister: boolean
  canEditVisit: boolean
  canDeleteVisit: boolean
  canCorrectAttendance: boolean
  canCancel: boolean
  dayClosed: boolean
  onRegister: () => void
  onEditVisit: () => void
  onDeleteVisit: () => void
  onCorrectAttendance: () => void
  onCancel: () => void
}

const TWO_HOURS = 2 * 60 * 60 * 1000

// Frase corta que ubica al administrador en el tiempo de la cita.
function momentoDeLaCita(inicio: string, now: number): { texto: string; tono: 'espera' | 'ahora' | 'tarde' } {
  const start = new Date(inicio).getTime()
  if (!Number.isFinite(start)) return { texto: '', tono: 'espera' }
  const minutes = Math.round((start - now) / 60000)
  if (minutes > 0) {
    if (minutes < 60) return { texto: `Empieza en ${minutes} min`, tono: 'espera' }
    return { texto: `Empieza ${formatTimeMexico(inicio)}`, tono: 'espera' }
  }
  if (now < start + TWO_HOURS) {
    return { texto: `Registro hasta ${formatTimeMexico(new Date(start + TWO_HOURS).toISOString())}`, tono: 'ahora' }
  }
  return { texto: 'Pasaron +2 h', tono: 'tarde' }
}

const tonoClase = {
  espera: 'bg-zinc-100 text-zinc-700',
  ahora: 'bg-emerald-50 text-emerald-800',
  tarde: 'bg-amber-50 text-amber-900',
} as const

interface FilaProps {
  icon: React.ReactNode
  titulo: string
  detalle: string
  onClick: () => void
  disabled: boolean
  peligro?: boolean
}

const Fila: React.FC<FilaProps> = ({ icon, titulo, detalle, onClick, disabled, peligro = false }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`group flex min-h-16 w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${
      peligro ? 'hover:bg-red-50' : 'hover:bg-zinc-50'
    }`}
  >
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
      peligro ? 'bg-red-50 text-red-700' : 'bg-zinc-100 text-zinc-800'
    }`}>
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className={`block text-sm font-bold ${peligro ? 'text-red-800' : 'text-zinc-900'}`}>{titulo}</span>
      <span className="mt-0.5 block text-xs font-medium leading-snug text-zinc-500">{detalle}</span>
    </span>
    <ChevronRight className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${peligro ? 'text-red-300' : 'text-zinc-300'}`} />
  </button>
)

export const AccionesCitaAdmin: React.FC<AccionesCitaAdminProps> = ({
  inicio, statusCita, now, saving, visitRegistered, canRegister, canEditVisit, canDeleteVisit,
  canCorrectAttendance, canCancel, dayClosed,
  onRegister, onEditVisit, onDeleteVisit, onCorrectAttendance, onCancel,
}) => {
  const momento = momentoDeLaCita(inicio, now)
  const cancelada = statusCita === 'cancelada' || statusCita === 'cancelada_google'
  const esperandoHora = !visitRegistered && !canRegister && ['pendiente', 'finalizada'].includes(statusCita)

  // Acción principal: lo que más se usa en ese momento.
  let principal: { titulo: string; detalle: string; icon: React.ReactNode; onClick: () => void } | null = null
  if (visitRegistered && canEditVisit) {
    principal = { titulo: 'Editar servicios del ticket', detalle: 'Cambia servicios o barberos que participaron', icon: <PencilLine className="h-5 w-5" />, onClick: onEditVisit }
  } else if (canRegister) {
    principal = { titulo: 'Registrar visita', detalle: 'Servicios y barberos que participaron', icon: <Scissors className="h-5 w-5" />, onClick: onRegister }
  }

  const filas: FilaProps[] = []
  if (canCorrectAttendance) {
    filas.push({
      icon: statusCita === 'inasistencia' ? <ClipboardCheck className="h-5 w-5" /> : <UserX className="h-5 w-5" />,
      titulo: statusCita === 'inasistencia' ? 'Corregir inasistencia' : 'Corregir asistencia',
      detalle: statusCita === 'inasistencia' ? 'Sí vino: márcalo como «Asistió»' : 'Marca si asistió o no asistió',
      onClick: onCorrectAttendance, disabled: saving,
    })
  }
  if (visitRegistered && canDeleteVisit) {
    filas.push({
      icon: <Trash2 className="h-5 w-5" />, titulo: 'Eliminar registro',
      detalle: now >= new Date(inicio).getTime() + TWO_HOURS
        ? 'La cita quedará como inasistencia y se avisará al cliente'
        : 'La cita vuelve a Pendiente', onClick: onDeleteVisit, disabled: saving, peligro: true,
    })
  }
  if (canCancel) {
    filas.push({
      icon: <XCircle className="h-5 w-5" />, titulo: 'Cancelar cita en nombre del cliente',
      detalle: 'Libera el horario y le avisa por WhatsApp', onClick: onCancel, disabled: saving, peligro: true,
    })
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm" aria-labelledby="acciones-cita-admin">
      <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-4">
        <h3 id="acciones-cita-admin" className="whitespace-nowrap text-base font-bold text-zinc-900">Qué hacer ahora</h3>
        {momento.texto && !cancelada && (
          <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${tonoClase[momento.tono]}`}>{momento.texto}</span>
        )}
      </div>

      {principal && (
        <div className="px-4">
          <button
            type="button"
            onClick={principal.onClick}
            disabled={saving}
            className="group flex min-h-[4.5rem] w-full items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-left text-white shadow-sm transition-colors hover:bg-zinc-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10">{principal.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold">{principal.titulo}</span>
              <span className="mt-0.5 block text-xs font-medium text-white/70">{principal.detalle}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-white/60 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
      )}

      {filas.length > 0 && (
        <div className={`px-2 pb-2 ${principal ? 'pt-2' : ''}`}>
          {filas.map((fila, index) => (
            <React.Fragment key={fila.titulo}>
              {index > 0 && fila.peligro && !filas[index - 1].peligro && <div className="mx-3 my-1 border-t border-zinc-100" />}
              <Fila {...fila} />
            </React.Fragment>
          ))}
        </div>
      )}

      {(esperandoHora || cancelada || (!principal && filas.length === 0)) && (
        <p className="mx-4 mb-4 mt-1 rounded-2xl bg-zinc-50 px-3 py-3 text-sm text-zinc-500">
          {cancelada ? 'Esta cita ya está cancelada.'
            : esperandoHora ? (dayClosed ? 'La caja de ese día está cerrada.' : 'El registro se habilita desde la hora de la cita y durante las siguientes 2 horas.')
              : visitRegistered ? 'La visita de esta cita ya está registrada.' : 'No hay nada pendiente en esta cita.'}
        </p>
      )}
    </section>
  )
}
