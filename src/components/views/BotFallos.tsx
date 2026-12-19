import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Bot, CheckCircle2, Loader2, RefreshCw, UserX, Wrench } from 'lucide-react'
import type { BotFalloItem, FalloEstado, FalloGravedad } from '../../types'
import { getBotFallos } from '../../utils/adminApi'
import { useBotFallos } from '../../context/BotFallosContext'
import {
  estadoBadge,
  FILTRO_ESTADOS,
  FILTRO_GRAVEDADES,
  GRAVEDAD_LABEL,
  GRAVEDAD_TONO,
  clienteSinAtender,
  haceTiempo,
  revisionAviso,
  revisionTexto,
} from '../../utils/botFallos'
import { Badge } from '../BotFallos/Badge'
import { BotFalloDetalleView } from './BotFalloDetalle'
import { ClientChat } from './ClientChat'

const POLL_MS = 15_000

const Stat: React.FC<{ label: string; value: number; icon: React.ReactNode; alert?: boolean }> = ({ label, value, icon, alert }) => (
  <div className="flex min-w-0 items-center gap-3 border-b border-zinc-200 px-2 py-3">
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${alert && value > 0 ? 'border-red-600 text-red-600' : 'border-zinc-200 text-zinc-500'}`}>{icon}</span>
    <div className="min-w-0">
      <p className="text-2xl font-black leading-none tabular-nums text-zinc-900">{value}</p>
      <p className="mt-1 text-xs font-semibold text-zinc-500">{label}</p>
    </div>
  </div>
)

const Chips: React.FC<{
  label: string
  options: Array<{ id: string; label: string }>
  value: string
  onChange: (id: string) => void
}> = ({ label, options, value, onChange }) => (
  <div>
    <p className="mb-1.5 text-sm font-bold text-zinc-900">{label}</p>
    <div className="flex flex-wrap gap-2 pb-1" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id || 'todos'}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-xl min-h-11 shrink-0 border px-3 py-2 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${value === option.id ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-500'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  </div>
)

const CaseCard: React.FC<{ caso: BotFalloItem; now: number; onOpen: () => void }> = ({ caso, now, onOpen }) => {
  const estado = estadoBadge(caso)
  const esNuevo = caso.estado === 'nuevo'
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`w-full rounded-2xl border bg-white p-4 text-left shadow-sm transition-colors hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900 ${
          esNuevo && (caso.gravedad === 'alta' || clienteSinAtender(caso)) ? 'border-red-200' : 'border-zinc-200'
        }`}
      >
        <span className="flex flex-wrap items-center gap-2">
          <Badge tono={GRAVEDAD_TONO[caso.gravedad]}>Gravedad {GRAVEDAD_LABEL[caso.gravedad].toLowerCase()}</Badge>
          <Badge tono={estado.tono}>{estado.label}</Badge>
          {clienteSinAtender(caso) && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600">
              <span className="rounded-full h-2 w-2 bg-red-600" aria-hidden="true" /> Cliente sin atender
            </span>
          )}
        </span>
        <span className="mt-2 block text-sm font-bold text-zinc-900">{caso.tipo || 'Fallo del bot'}</span>
        <span className="mt-1 line-clamp-2 block text-sm text-zinc-500">{caso.resumen}</span>
        <span className="mt-2 flex items-center justify-between gap-2 text-xs font-semibold text-zinc-500">
          <span className="truncate">{caso.clienteNombre || caso.clienteTelefono || 'Cliente'}</span>
          <span className="shrink-0">{haceTiempo(caso.ocurrioEn, now)}</span>
        </span>
      </button>
    </li>
  )
}

export const BotFallos: React.FC = () => {
  const { summary, refresh: refreshSummary } = useBotFallos()
  const [items, setItems] = useState<BotFalloItem[]>([])
  const [estado, setEstado] = useState<FalloEstado | ''>('')
  const [gravedad, setGravedad] = useState<FalloGravedad | ''>('')
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [chat, setChat] = useState<{ telefono: string; nombre: string } | null>(null)
  const inFlight = useRef(false)
  const loaded = useRef(0)

  const load = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      // Al refrescar se vuelve a pedir todo lo que ya se había cargado para no perder páginas.
      const wanted = Math.max(1, Math.ceil(loaded.current / 50))
      let offset = 0
      let all: BotFalloItem[] = []
      let more = false
      for (let page = 0; page < wanted; page += 1) {
        const data = await getBotFallos({ estado, gravedad, offset })
        all = all.concat(data.items)
        more = data.hasMore
        offset += data.items.length
        if (!data.hasMore) break
      }
      loaded.current = all.length
      setItems(all)
      setHasMore(more)
      setError('')
      setNow(Date.now())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar los fallos del bot.')
    } finally {
      inFlight.current = false
      setLoading(false)
    }
  }, [estado, gravedad])

  useEffect(() => {
    loaded.current = 0
    setLoading(true)
    void load()
  }, [load])

  // La bandeja sigue actualizando mientras se revisa un caso; se pausa al abrir un chat.
  const listVisible = !chat
  useEffect(() => {
    if (!listVisible) return
    const timer = window.setInterval(() => {
      if (!document.hidden) void load()
    }, POLL_MS)
    const onVisible = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load, listVisible])

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const data = await getBotFallos({ estado, gravedad, offset: items.length })
      setItems((current) => {
        const known = new Set(current.map((item) => item.id))
        const next = current.concat(data.items.filter((item) => !known.has(item.id)))
        loaded.current = next.length
        return next
      })
      setHasMore(data.hasMore)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar más casos.')
    } finally {
      setLoadingMore(false)
    }
  }

  const refreshAll = () => {
    void load()
    refreshSummary()
  }

  if (chat) {
    return <ClientChat telefono={chat.telefono} nombre={chat.nombre} backLabel="Caso del bot" onBack={() => setChat(null)} />
  }

  const aviso = revisionAviso(summary?.revision, now)

  return (
    <div className="min-h-full bg-zinc-50 pb-6">
      <header className="border-b border-zinc-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-4xl">Fallos del bot</h1>
            <p className="mt-1 text-sm font-medium text-zinc-500">
              {summary ? revisionTexto(summary.revision, now) : 'Cargando resumen…'}
            </p>
          </div>
          <button type="button" onClick={refreshAll}
            className="rounded-xl inline-flex min-h-11 shrink-0 items-center gap-1.5 border border-zinc-200 px-3 text-xs font-bold text-zinc-900 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
            <RefreshCw className="h-3.5 w-3.5" /> Actualizar
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-[90rem] space-y-4 px-4 pt-4 sm:px-6">
        {aviso && (
          <div role="alert" className="rounded-xl flex items-start gap-2 border-l-4 border-red-600 bg-white px-3 py-3 text-sm font-semibold text-zinc-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{aviso}</span>
          </div>
        )}

        <section
          aria-label="Resumen"
          className={`${selectedId ? 'hidden lg:grid' : 'grid'} grid-cols-2 gap-x-3 rounded-2xl border border-zinc-200 bg-white px-2 sm:grid-cols-4`}
        >
          <Stat label="Casos nuevos" value={summary?.nuevos ?? 0} icon={<Bot className="h-4 w-4" />} alert />
          <Stat label="De gravedad alta" value={summary?.nuevosGraves ?? 0} icon={<AlertTriangle className="h-4 w-4" />} alert />
          <Stat label="Clientes sin atender" value={summary?.clientesPendientes ?? 0} icon={<UserX className="h-4 w-4" />} alert />
          <Stat label="En corrección" value={summary?.enCorreccion ?? 0} icon={<Wrench className="h-4 w-4" />} />
        </section>

        <section
          aria-label="Filtros"
          className={`${selectedId ? 'hidden lg:grid' : 'grid'} gap-3 border-b border-zinc-200 pb-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]`}
        >
          <Chips label="Estado" options={FILTRO_ESTADOS} value={estado} onChange={(id) => setEstado(id as FalloEstado | '')} />
          <Chips label="Gravedad" options={FILTRO_GRAVEDADES} value={gravedad} onChange={(id) => setGravedad(id as FalloGravedad | '')} />
        </section>

        {error && <p role="alert" className="rounded-xl border-l-4 border-red-600 bg-white p-3 text-sm font-bold text-zinc-900">{error}</p>}

        <div className={selectedId ? 'grid items-start gap-5 lg:grid-cols-[minmax(300px,0.78fr)_minmax(0,1.22fr)]' : ''}>
          <section className={selectedId ? 'hidden lg:block' : ''} aria-label="Casos detectados">
            {loading ? (
              <p role="status" className="flex items-center gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-6 text-sm font-medium text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando casos…</p>
            ) : items.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-left">
                <CheckCircle2 className="h-6 w-6 text-emerald-700" />
                <p className="mt-2 text-sm font-medium text-zinc-500">
                  {estado || gravedad ? 'No hay casos con esos filtros.' : 'No hay fallos registrados. El bot está en orden.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {items.map((caso) => (
                  <CaseCard key={caso.id} caso={caso} now={now} onOpen={() => setSelectedId(caso.id)} />
                ))}
              </ul>
            )}

            {hasMore && (
              <button type="button" onClick={loadMore} disabled={loadingMore}
                className="rounded-xl mt-4 min-h-11 w-full border border-zinc-200 bg-white px-4 py-3 text-sm font-bold text-zinc-900 hover:bg-zinc-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
                {loadingMore ? 'Cargando…' : 'Cargar más casos'}
              </button>
            )}
          </section>

          {selectedId && (
            <section className="min-w-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
              <BotFalloDetalleView
                id={selectedId}
                onBack={() => { setSelectedId(null); refreshAll() }}
                onChanged={refreshAll}
                onOpenChat={(telefono, nombre) => setChat({ telefono, nombre })}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
