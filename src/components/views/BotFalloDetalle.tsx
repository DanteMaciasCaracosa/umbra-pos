import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Bot, Check, CheckCircle2, ExternalLink, Loader2, MessageCircle, User, XCircle } from 'lucide-react'
import type { BotFalloDetalle, BotFalloEvidencia } from '../../types'
import { corregirBotFallo, descartarBotFallo, getBotFallo, resolverBotFalloAMano } from '../../utils/adminApi'
import { tienePermiso } from '../../utils/adminAuth'
import {
  clienteSinAtender,
  estadoBadge,
  evidenciaAutor,
  formatFalloFecha,
  GRAVEDAD_LABEL,
  GRAVEDAD_TONO,
  haceTiempo,
  iaPasos,
  type PasoEstado,
} from '../../utils/botFallos'
import { Badge } from '../BotFallos/Badge'

const POLL_MS = 15_000
// Mientras la IA trabaja se revisa más seguido para ver el avance casi en vivo.
const POLL_ACTIVE_MS = 5_000

interface Props {
  id: string
  onBack: () => void
  onChanged: () => void
  onOpenChat: (telefono: string, nombre: string) => void
}

const Bloque: React.FC<{ titulo: string; texto: string }> = ({ titulo, texto }) => (
  <section className="border-b border-zinc-200 px-4 py-3">
    <h3 className="text-sm font-bold text-zinc-900">{titulo}</h3>
    <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-500">{texto || 'Sin información.'}</p>
  </section>
)

const Burbuja: React.FC<{ item: BotFalloEvidencia }> = ({ item }) => {
  if (item.de === 'sistema') {
    return <p className="mx-auto max-w-[85%] py-1 text-center text-[11px] font-medium text-zinc-400">{item.texto}</p>
  }
  const cliente = item.de === 'cliente'
  const bot = item.de === 'bot'
  const estilo = cliente
    ? 'bg-white text-zinc-900 border border-zinc-200 rounded-bl-md'
    : bot
      ? 'bg-zinc-100 text-zinc-900 border border-zinc-200 rounded-br-md'
      : 'bg-zinc-900 text-white rounded-br-md'
  return (
    <div className={`flex ${cliente ? 'justify-start' : 'justify-end'}`}>
      <div className={`max-w-[85%] rounded-md px-3.5 py-2.5 sm:max-w-[70%] ${estilo}`}>
        <p className={`mb-1 flex items-center gap-1 text-xs font-bold ${cliente || bot ? 'text-zinc-500' : 'text-white/80'}`}>
          {bot ? <Bot className="h-3 w-3" /> : cliente ? <User className="h-3 w-3" /> : null}
          {evidenciaAutor(item.de)}
        </p>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{item.texto}</p>
        {item.hora && <p className={`mt-1 text-right text-[11px] font-medium ${cliente || bot ? 'text-zinc-500' : 'text-white/70'}`}>{formatFalloFecha(item.hora)}</p>}
      </div>
    </div>
  )
}

const PASO_CLASES: Record<PasoEstado, string> = {
  hecho: 'bg-emerald-700 text-white',
  actual: 'bg-zinc-900 text-white',
  pendiente: 'border border-zinc-200 bg-white text-zinc-500',
  fallo: 'bg-red-600 text-white',
}

const Avance: React.FC<{ caso: BotFalloDetalle }> = ({ caso }) => {
  const pasos = iaPasos(caso)
  if (pasos.length === 0) return null
  const fallo = pasos.some((paso) => paso.estado === 'fallo')
  return (
    <section
      aria-live="polite"
      className={`rounded-2xl border px-4 py-4 ${fallo ? 'border-red-600 bg-white' : 'border-zinc-200 bg-white'}`}
    >
      <h3 className="text-sm font-bold text-zinc-900">Avance de la corrección</h3>
      <ol className="mt-3 grid grid-cols-4 gap-1.5">
        {pasos.map((paso, index) => (
          <li key={paso.id} className="flex flex-col items-center gap-1.5 text-center">
            <span className={`rounded-full flex h-9 w-9 items-center justify-center text-xs font-bold ${PASO_CLASES[paso.estado]}`}>
              {paso.estado === 'hecho' ? <Check className="h-4 w-4" />
                : paso.estado === 'fallo' ? <XCircle className="h-4 w-4" />
                  : paso.estado === 'actual' ? <Loader2 className="h-4 w-4 animate-spin" />
                    : index + 1}
            </span>
            <span className={`text-xs font-bold leading-tight ${paso.estado === 'pendiente' ? 'text-zinc-500' : 'text-zinc-900'}`}>{paso.label}</span>
          </li>
        ))}
      </ol>
      {caso.ia.mensaje && <p className={`mt-3 text-sm font-medium ${fallo ? 'text-red-600' : 'text-zinc-500'}`}>{caso.ia.mensaje}</p>}
      {caso.ia.actualizadoEn && (
        <p className="mt-1 text-[11px] font-semibold text-zinc-400">Actualizado {haceTiempo(caso.ia.actualizadoEn)}</p>
      )}
      {caso.ia.detalle && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-bold text-zinc-600">Ver detalle técnico</summary>
          <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-white/70 p-3 text-xs text-zinc-700">{caso.ia.detalle}</p>
        </details>
      )}
      {caso.desplegadoEn && (
          <p className="mt-3 flex items-center gap-1.5 text-sm font-bold text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> Desplegado el {formatFalloFecha(caso.desplegadoEn)}
        </p>
      )}
      {caso.ia.commitUrl && (
        <a href={caso.ia.commitUrl} target="_blank" rel="noopener noreferrer"
          className="rounded-xl mt-3 inline-flex min-h-11 items-center gap-1.5 bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
          Ver el cambio <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </section>
  )
}

const DECISION_LABEL: Record<string, string> = {
  descartado: 'Descartado',
  resuelto_a_mano: 'Marcado como resuelto a mano',
}

export const BotFalloDetalleView: React.FC<Props> = ({ id, onBack, onChanged, onOpenChat }) => {
  const [caso, setCaso] = useState<BotFalloDetalle | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [nota, setNota] = useState('')
  const [accionNota, setAccionNota] = useState<'descartar' | 'resolver' | null>(null)
  const inFlight = useRef(false)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const puedeGestionar = tienePermiso('bot-fallos:gestionar')
  const puedeChat = tienePermiso('chat:leer')

  const load = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      const data = await getBotFallo(id)
      setCaso(data.caso)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar el caso.')
    } finally {
      inFlight.current = false
      setLoading(false)
    }
  }, [id])

  const enCurso = Boolean(caso?.ia.enCurso)
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => {
      if (!document.hidden) void load()
    }, enCurso ? POLL_ACTIVE_MS : POLL_MS)
    const onVisible = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load, enCurso])

  useEffect(() => {
    if (!confirmando) return
    cancelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setConfirmando(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmando])

  const ejecutar = async (accion: () => Promise<{ caso: BotFalloDetalle }>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = await accion()
      setCaso(data.caso)
      setAccionNota(null)
      setNota('')
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la acción.')
      // Si otra persona ya cambió el caso, se muestra su estado actual.
      void load()
    } finally {
      setBusy(false)
      setConfirmando(false)
    }
  }

  if (loading && !caso) {
    return (
    <div className="min-h-full bg-zinc-100 p-4">
        <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-bold text-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"><ArrowLeft className="h-4 w-4" /> Fallos del bot</button>
        <p className="flex items-center gap-2 py-6 text-sm font-medium text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando caso…</p>
      </div>
    )
  }

  if (!caso) {
    return (
      <div className="min-h-full bg-zinc-100 p-4">
        <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-bold text-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"><ArrowLeft className="h-4 w-4" /> Fallos del bot</button>
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-600">{error || 'No se encontró el caso.'}</p>
      </div>
    )
  }

  const badge = estadoBadge(caso)
  const puedeDecidir = puedeGestionar && caso.acciones.corregir
  const cerrado = caso.estado === 'descartado' || caso.estado === 'resuelto_a_mano'

  return (
    <div className="min-h-full bg-white pb-8">
      <header className="border-b border-zinc-200 bg-white px-4 py-4 sm:px-6">
        <button type="button" onClick={onBack} className="mb-3 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-bold text-zinc-500 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
          <ArrowLeft className="h-4 w-4" /> Fallos del bot
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tono={GRAVEDAD_TONO[caso.gravedad]}>Gravedad {GRAVEDAD_LABEL[caso.gravedad].toLowerCase()}</Badge>
          <Badge tono={badge.tono}>{badge.label}</Badge>
          {clienteSinAtender(caso) && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600">
              <span className="rounded-full h-2 w-2 bg-red-600" aria-hidden="true" /> Cliente sin atender
            </span>
          )}
        </div>
        <h1 className="mt-2 text-lg font-bold text-zinc-900">{caso.tipo || 'Fallo del bot'}</h1>
        <p className="mt-1 text-xs font-semibold text-zinc-500">
          {caso.clienteNombre || 'Cliente'}{caso.clienteTelefono ? ` · ${caso.clienteTelefono}` : ''} · {formatFalloFecha(caso.ocurrioEn)}
        </p>
        {puedeChat && caso.clienteTelefono && (
          <button
            type="button"
            onClick={() => onOpenChat(caso.clienteTelefono, caso.clienteNombre)}
            className="rounded-xl mt-3 inline-flex min-h-11 items-center gap-2 border border-zinc-200 bg-white px-4 py-3 text-sm font-bold text-zinc-900 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
          >
            <MessageCircle className="h-4 w-4" /> Abrir chat del cliente
          </button>
        )}
      </header>

      <div className="space-y-3 px-4 pt-4 sm:px-6">
        {error && <p role="alert" className="rounded-xl border-l-4 border-red-600 bg-white p-3 text-sm font-bold text-zinc-900">{error}</p>}

        {caso.resumen && (
          <p className="rounded-2xl border-l-4 border-red-600 bg-zinc-900 p-4 text-sm font-medium leading-relaxed text-white">{caso.resumen}</p>
        )}

        <Avance caso={caso} />

        <Bloque titulo="Qué pidió el cliente" texto={caso.pidioCliente} />
        <Bloque titulo="Qué hizo el bot" texto={caso.hizoBot} />
        <Bloque titulo="Por qué pasó" texto={caso.causaProbable} />
        <Bloque titulo="Qué se propone corregir" texto={caso.arregloPropuesto} />

        <section aria-label="Conversación" className="rounded-2xl border border-zinc-200 bg-zinc-100 p-3">
          <h3 className="mb-3 px-1 text-sm font-bold text-zinc-900">Conversación</h3>
          {caso.evidencia.length === 0 ? (
            <p className="px-1 pb-1 text-sm font-medium text-zinc-500">El monitor no guardó mensajes de este caso.</p>
          ) : (
            <div className="space-y-2">
              {caso.evidencia.map((item) => <Burbuja key={`${item.id}-${item.hora || ''}`} item={item} />)}
            </div>
          )}
        </section>

        {cerrado && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-4">
            <h3 className="text-sm font-bold text-zinc-900">Decisión</h3>
            <p className="mt-1.5 text-sm font-bold text-zinc-900">
              {DECISION_LABEL[caso.estado]}{caso.decididoPor ? ` por ${caso.decididoPor === 'admin' ? 'el administrador' : caso.decididoPor}` : ''}
              {caso.decididoEn ? ` · ${formatFalloFecha(caso.decididoEn)}` : ''}
            </p>
            {caso.nota && <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-zinc-500">{caso.nota}</p>}
          </section>
        )}

        {puedeDecidir && (
          <section className="space-y-2 rounded-2xl border border-zinc-200 bg-white p-4" aria-label="Acciones">
            <h3 className="text-sm font-bold text-zinc-900">Qué quieres hacer</h3>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmando(true)}
              className="rounded-xl min-h-12 w-full bg-zinc-900 px-4 py-3.5 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
            >
              {caso.acciones.reintento ? 'Reintentar corrección y desplegar' : 'Corregir y desplegar'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => { setAccionNota(accionNota === 'resolver' ? null : 'resolver'); setNota('') }}
                className={`rounded-xl min-h-12 border px-3 py-3 text-sm font-bold disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${accionNota === 'resolver' ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 text-zinc-500 hover:bg-zinc-100'}`}
              >
                Resuelto a mano
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => { setAccionNota(accionNota === 'descartar' ? null : 'descartar'); setNota('') }}
                className={`rounded-xl min-h-12 border px-3 py-3 text-sm font-bold disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${accionNota === 'descartar' ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 text-zinc-500 hover:bg-zinc-100'}`}
              >
                Descartar
              </button>
            </div>
            {accionNota && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-100 p-3">
                <label htmlFor="fallo-nota" className="text-sm font-bold text-zinc-900">
                  {accionNota === 'descartar' ? '¿Por qué lo descartas? (opcional)' : '¿Cómo lo resolviste? (opcional)'}
                </label>
                <textarea
                  id="fallo-nota"
                  value={nota}
                  onChange={(event) => setNota(event.target.value)}
                  rows={3}
                  maxLength={500}
                  className="rounded-xl w-full resize-none border border-zinc-200 bg-white px-3 py-2.5 text-base text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void ejecutar(() => (
                    accionNota === 'descartar' ? descartarBotFallo(caso.id, nota) : resolverBotFalloAMano(caso.id, nota)
                  ))}
                  className="rounded-xl min-h-12 w-full bg-zinc-900 px-4 py-3 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                >
                  {busy ? 'Guardando…' : accionNota === 'descartar' ? 'Confirmar: descartar' : 'Confirmar: resuelto a mano'}
                </button>
              </div>
            )}
          </section>
        )}

        {caso.estado === 'enviado_ia' && caso.ia.enCurso && (
          <p className="flex items-start gap-2 rounded-xl border border-zinc-200 bg-white p-3 text-xs font-semibold text-zinc-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Mientras la IA trabaja no se puede cambiar el caso. Esta pantalla se actualiza sola.
          </p>
        )}
      </div>

      {confirmando && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/60 p-4 sm:items-center" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="confirmar-titulo" className="rounded-3xl w-full max-w-md border-t-4 border-red-600 bg-white p-5 shadow-2xl">
            <h2 id="confirmar-titulo" className="text-xl font-bold text-zinc-900">¿Corregir y desplegar?</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-500">
              La IA corregirá el bot y, si todas las pruebas pasan, lo subirá a producción.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button ref={cancelRef} type="button" onClick={() => setConfirmando(false)} disabled={busy}
                className="rounded-xl min-h-12 border border-zinc-200 px-4 py-3 text-sm font-bold text-zinc-500 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
                Cancelar
              </button>
              <button type="button" disabled={busy} onClick={() => void ejecutar(() => corregirBotFallo(caso.id))}
                className="rounded-xl min-h-12 bg-zinc-900 px-4 py-3 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
                {busy ? 'Enviando…' : 'Sí, corregir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
