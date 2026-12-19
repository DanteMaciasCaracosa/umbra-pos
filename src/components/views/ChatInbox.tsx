import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, MessageCircle, User, Wifi, WifiOff } from 'lucide-react'
import type { ChatInboxFilter, ChatInboxItem, ChatLiveEvent } from '../../types'
import {
  abrirEventosChat,
  deshacerChatInboxAtendido,
  getChatInbox,
  marcarChatInboxAtendido,
} from '../../utils/adminApi'
import { esAdmin } from '../../utils/adminAuth'
import { useChatAttention } from '../../context/ChatAttentionContext'
import { relativeChatTime } from '../../utils/chat'

const POLL_MS = 8_000
const FILTERS: Array<{ id: ChatInboxFilter; label: string }> = [
  { id: 'todas', label: 'Todas' },
  { id: 'sin-leer', label: 'Sin leer' },
  { id: 'por-atender', label: 'Por atender' },
  { id: 'atendidas', label: 'Atendidas' },
]
const previewPrefix: Record<string, string> = {
  bot: 'Bot: ',
  equipo: 'Equipo: ',
  sistema: '',
  cliente: '',
}

interface ChatInboxProps {
  onOpen: (item: ChatInboxItem) => void
}

type LiveState = 'conectando' | 'en-vivo' | 'reconectando' | 'consulta'

const parseEventBlock = (block: string): ChatLiveEvent | null => {
  const data = block.split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n')
  if (!data) return null
  try {
    const value = JSON.parse(data) as ChatLiveEvent
    return value && typeof value.tipo === 'string' ? value : null
  } catch {
    return null
  }
}

export const ChatInbox: React.FC<ChatInboxProps> = ({ onOpen }) => {
  const { refresh: refreshAttention, refreshAppointments } = useChatAttention()
  const admin = esAdmin()
  const [items, setItems] = useState<ChatInboxItem[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [workingOn, setWorkingOn] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [filter, setFilter] = useState<ChatInboxFilter>('todas')
  const [search, setSearch] = useState('')
  const [live, setLive] = useState<LiveState>('conectando')
  const inFlight = useRef(false)
  const refreshQueued = useRef(false)
  const refreshLatest = useRef<() => Promise<void>>(async () => undefined)

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      refreshQueued.current = true
      return
    }
    inFlight.current = true
    try {
      const data = await getChatInbox(1, { query: search, filter })
      setItems(data.items)
      setPage(data.page)
      setHasMore(data.hasMore)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar la bandeja.')
    } finally {
      inFlight.current = false
      setLoading(false)
      if (refreshQueued.current) {
        refreshQueued.current = false
        queueMicrotask(() => { void refreshLatest.current() })
      }
    }
  }, [filter, search])

  useEffect(() => {
    refreshLatest.current = refresh
  }, [refresh])

  useEffect(() => {
    setLoading(true)
    const debounce = window.setTimeout(() => { void refresh() }, search ? 250 : 0)
    return () => window.clearTimeout(debounce)
  }, [refresh, search])

  useEffect(() => {
    const poll = window.setInterval(() => {
      if (!document.hidden && live !== 'en-vivo') void refresh()
    }, POLL_MS)
    const onVisible = () => {
      if (!document.hidden && live !== 'en-vivo') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [live, refresh])

  useEffect(() => {
    let stopped = false
    let controller: AbortController | null = null
    let retryTimer: number | null = null
    let retryMs = 1_000

    const connect = async () => {
      if (stopped || document.hidden) return
      controller = new AbortController()
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
      try {
        setLive((current) => current === 'en-vivo' ? current : 'conectando')
        const response = await abrirEventosChat(controller.signal)
        if (!response.ok || !response.body) throw new Error('No se pudo abrir el canal en vivo.')
        reader = response.body.getReader()
        setLive('en-vivo')
        retryMs = 1_000
        const decoder = new TextDecoder()
        let buffer = ''
        while (!stopped) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const blocks = buffer.split(/\r?\n\r?\n/)
          buffer = blocks.pop() || ''
          for (const block of blocks) {
            const event = parseEventBlock(block)
            if (!event) continue
            if (event.tipo === 'canal_sin_webhook') {
              setLive('consulta')
              continue
            }
            if (event.tipo === 'canal_listo') {
              setLive('en-vivo')
              void refresh()
              continue
            }
            void refresh()
            refreshAttention()
            refreshAppointments()
          }
        }
        if (!stopped && !document.hidden) throw new Error('El canal en vivo se cerró.')
      } catch {
        if (!stopped && !document.hidden) {
          setLive('reconectando')
          retryTimer = window.setTimeout(() => { void connect() }, retryMs)
          retryMs = Math.min(30_000, retryMs * 2)
        }
      } finally {
        reader?.releaseLock()
      }
    }
    const onVisibility = () => {
      if (document.hidden) {
        controller?.abort()
        if (retryTimer !== null) window.clearTimeout(retryTimer)
        retryTimer = null
        setLive('consulta')
      } else {
        if (retryTimer !== null) window.clearTimeout(retryTimer)
        retryTimer = null
        void connect()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    void connect()
    return () => {
      stopped = true
      controller?.abort()
      if (retryTimer !== null) window.clearTimeout(retryTimer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh, refreshAttention, refreshAppointments])

  const loadMore = async () => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const data = await getChatInbox(page + 1, { query: search, filter })
      setItems((current) => {
        const byId = new Map(current.map((item) => [item.conversationId, item]))
        for (const item of data.items) byId.set(item.conversationId, item)
        return [...byId.values()].sort((a, b) =>
          (Date.parse(b.lastActivityAt || '') || 0) - (Date.parse(a.lastActivityAt || '') || 0))
      })
      setPage(data.page)
      setHasMore(data.hasMore)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar más chats.')
    } finally {
      setLoadingMore(false)
    }
  }

  const toggleAttended = async (item: ChatInboxItem) => {
    setWorkingOn(item.conversationId)
    setError('')
    setActionMessage('')
    try {
      if (item.markedAttended) {
        await deshacerChatInboxAtendido(item)
        setActionMessage('Se deshizo la marca de atendida.')
      } else {
        await marcarChatInboxAtendido(item)
        setActionMessage('Conversación marcada como atendida.')
      }
      await refresh()
      refreshAttention()
      refreshAppointments()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la atención.')
    } finally {
      setWorkingOn(null)
    }
  }

  const pendingCount = items.filter((item) => item.attention.needsAttention).length
  const unreadCount = items.filter((item) => item.unread).length
  const liveLabel: Record<LiveState, string> = {
    conectando: 'Conectando',
    'en-vivo': 'En vivo',
    reconectando: 'Reconectando',
    consulta: 'Consulta periódica',
  }
  const liveIsUp = live === 'en-vivo'

  return (
    <section className="px-4 pb-6 pt-4 sm:px-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold leading-tight text-zinc-900">Chats</h2>
          {!admin && <p className="mt-1 text-xs text-zinc-500">Chats de citas de hoy dentro de su ventana</p>}
        </div>
        <span
          role="status"
          aria-label={`Actualización: ${liveLabel[live]}`}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xs font-semibold text-zinc-500"
        >
          {liveIsUp
            ? <Wifi className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            : <WifiOff className="h-4 w-4" aria-hidden="true" />}
          <span className="hidden sm:inline">{liveLabel[live]}</span>
          <span className="sr-only sm:hidden">{liveLabel[live]}</span>
        </span>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {FILTERS.map(({ id, label }) => {
          const count = id === 'sin-leer' ? unreadCount : id === 'por-atender' ? pendingCount : 0
          return (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-full min-h-10 border px-2.5 py-1.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${
                filter === id
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-500'
              }`}
            >
              {label}
              {count > 0 && <span className="ml-1.5 tabular-nums">({count})</span>}
            </button>
          )
        })}
      </div>

      <label className="mb-4 block">
        <span className="sr-only">{admin ? 'Buscar chats por nombre o teléfono' : 'Buscar chats por nombre registrado'}</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={admin ? 'Nombre o teléfono' : 'Nombre registrado'}
          autoComplete="off"
          className="rounded-2xl min-h-11 w-full border border-zinc-200 bg-white px-4 text-base text-zinc-900 placeholder:text-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
        />
      </label>

      {error && (
        <p role="alert" className="rounded-xl mb-3 border border-red-200 bg-red-50 px-3 py-3 text-sm font-semibold text-zinc-900">
          {error}
        </p>
      )}
      {actionMessage && (
        <p role="status" className="rounded-xl mb-3 flex items-center gap-2 border-l-4 border-emerald-700 bg-white px-3 py-3 text-sm font-semibold text-zinc-900">
          <Check className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          {actionMessage}
        </p>
      )}

      {loading ? (
        <div role="status" aria-busy="true" aria-label="Cargando chats" className="space-y-2">
          {[0, 1, 2].map((row) => (
            <div key={row} className="rounded-2xl h-20 animate-pulse bg-zinc-100" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div role="status" className="rounded-2xl border border-zinc-200 bg-white px-4 py-10 text-left">
          <MessageCircle className="mb-3 h-6 w-6 text-zinc-500" aria-hidden="true" />
          <p className="font-semibold text-zinc-900">
            {filter === 'por-atender'
              ? 'No hay conversaciones por atender.'
              : filter === 'sin-leer'
                ? 'No hay mensajes sin leer.'
                : filter === 'atendidas'
                  ? 'Todavía no hay conversaciones atendidas.'
                  : search
                    ? 'No hay chats que coincidan con esa búsqueda.'
                    : 'No hay conversaciones disponibles.'}
          </p>
          {!admin && <p className="mt-1 text-sm text-zinc-500">Solo aparecen citas activas de hoy dentro de una hora de su horario.</p>}
        </div>
      ) : (
        <ul aria-label="Lista de conversaciones" className="space-y-2">
          {items.map((item) => {
            const isWorking = workingOn === item.conversationId
            return (
              <li
                key={item.conversationId}
                className={`rounded-2xl border bg-white p-3 shadow-sm ${
                  item.attention.needsAttention ? 'border-red-200' : 'border-zinc-200'
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className="rounded-xl mt-1 flex h-10 w-10 shrink-0 items-center justify-center border border-zinc-200 bg-zinc-100 text-zinc-500">
                    <User className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpen(item)}
                      className="block min-h-11 w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm font-bold text-zinc-900">{item.nombre || 'Cliente sin registro'}</span>
                          {item.unread && (
                            <span className="rounded-full shrink-0 border border-zinc-900 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              Sin leer
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-zinc-500">
                          {relativeChatTime(item.lastActivityAt)}
                        </span>
                      </span>
                      {admin && item.nombrePerfilWhatsapp && item.nombrePerfilWhatsapp !== item.nombre && (
                        <span className="block truncate text-xs text-zinc-500">WhatsApp: {item.nombrePerfilWhatsapp}</span>
                      )}
                      {admin && item.telefono && (
                        <span className="block truncate text-xs tabular-nums text-zinc-500">Tel. {item.telefono}</span>
                      )}
                      {item.lastMessage && (
                        <span className="mt-1 line-clamp-2 block text-sm leading-5 text-zinc-500">
                          {previewPrefix[item.lastMessage.author] || ''}{item.lastMessage.text}
                        </span>
                      )}
                      {item.attention.needsAttention && (
                        <span className="mt-2 inline-block rounded-full bg-red-50 px-2.5 py-1 text-left text-[11px] font-bold text-red-700">
                          {item.attention.label || 'Requiere atención'}
                          {item.attention.since ? ` · ${relativeChatTime(item.attention.since)}` : ''}
                        </span>
                      )}
                      {item.attended && !item.attention.needsAttention && (
                        <span className="mt-2 block text-xs font-semibold text-emerald-700">
                          {item.markedAttended ? 'Atendida manualmente' : 'Respondida por el equipo'}
                        </span>
                      )}
                    </button>
                    {(item.attention.needsAttention || item.markedAttended) && (
                      <button
                        type="button"
                        disabled={isWorking}
                        onClick={() => { void toggleAttended(item) }}
                        className="rounded-xl mt-2 inline-flex min-h-11 items-center gap-2 border border-zinc-200 px-3 text-xs font-bold text-zinc-900 hover:border-zinc-500 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      >
                        {isWorking
                          ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          : <Check className="h-4 w-4" aria-hidden="true" />}
                        {item.markedAttended ? 'Deshacer atendida' : 'Marcar atendida'}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={() => { void loadMore() }}
          disabled={loadingMore}
          className="rounded-xl mt-4 min-h-11 w-full border border-zinc-200 bg-white px-4 py-3 text-sm font-bold text-zinc-900 hover:border-zinc-500 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
        >
          {loadingMore ? 'Cargando…' : 'Cargar más conversaciones'}
        </button>
      )}
    </section>
  )
}
