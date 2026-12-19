import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Bot,
  Check,
  CheckCheck,
  Loader2,
  Lock,
  Mic,
  Paperclip,
  PauseCircle,
  Phone,
  Send,
  Square,
  Trash2,
  Undo2,
  User,
} from 'lucide-react'
import type { ChatMessage, ChatView } from '../../types'
import {
  enviarArchivoChat,
  enviarChatPorCita,
  enviarMensajeChat,
  getChat,
  getChatPorCita,
  type ChatReference,
} from '../../utils/adminApi'
import { esAdmin, tienePermiso } from '../../utils/adminAuth'
import { usePos } from '../../context/PosContext'
import { useChatAttention } from '../../context/ChatAttentionContext'
import {
  chatAuthorLabel,
  chatDayLabel,
  closedWindowNotice,
  formatChatTime,
  groupChatByDay,
  mergeChatMessages,
  parseWhatsappFormatting,
  relativeChatTime,
  windowUntilLabel,
} from '../../utils/chat'
import { ChatMessageAttachment } from './ChatMessageAttachment'
import { ChatAiAssistant } from './ChatAiAssistant'
import {
  CHAT_UPLOAD_ACCEPT,
  chooseVoiceRecordingMimeType,
  validateChatUploadFile,
  voiceRecordingExtension,
} from '../../utils/chatMedia'
import { formatTimeMexico } from '../../utils/fechas'

// Mientras el chat está abierto se actualiza solo cada pocos segundos.
const POLL_MS = 5_000

interface ClientChatProps {
  telefono?: string
  citaId?: number
  nombre?: string
  onBack: () => void
  backLabel?: string
}

const FormattedText: React.FC<{ text: string }> = ({ text }) => (
  <>
    {parseWhatsappFormatting(text).map((segment, index) => {
      const className = [segment.bold && 'font-bold', segment.italic && 'italic', segment.strike && 'line-through']
        .filter(Boolean).join(' ')
      return className ? <span key={index} className={className}>{segment.text}</span> : <React.Fragment key={index}>{segment.text}</React.Fragment>
    })}
  </>
)

// Confirmación de lectura estilo WhatsApp (solo vista del administrador).
const DeliveryTicks: React.FC<{ status?: ChatMessage['status']; light: boolean }> = ({ status, light }) => {
  if (!status) return null
  if (status === 'failed') return <AlertTriangle className="h-3.5 w-3.5 text-red-500" aria-label="No entregado" />
  if (status === 'read') return <CheckCheck className="h-3.5 w-3.5 text-sky-400" aria-label="Leído" />
  const tone = light ? 'text-white/60' : 'text-zinc-400'
  if (status === 'delivered') return <CheckCheck className={`h-3.5 w-3.5 ${tone}`} aria-label="Entregado" />
  return <Check className={`h-3.5 w-3.5 ${tone}`} aria-label="Enviado" />
}

// Burbuja del administrador: agrupa mensajes seguidos del mismo autor (nombre solo en el primero,
// «colita» solo en el último) y muestra hora + palomitas dentro de la burbuja, como un chat.
export const RichMessageBubble: React.FC<{
  message: ChatMessage; reference: ChatReference; first: boolean; last: boolean
}> = ({ message, reference, first, last }) => {
  if (message.author === 'sistema') {
    return <p className="mx-auto my-2 max-w-[85%] rounded-full bg-white/70 px-3 py-1 text-center text-[11px] font-medium text-zinc-500">{message.text}</p>
  }
  const fromCustomer = message.author === 'cliente'
  const isBot = message.author === 'bot'
  const dark = !fromCustomer && !isBot && !message.private
  let bubble = 'bg-zinc-900 text-white'
  if (fromCustomer) bubble = 'bg-white text-zinc-900 shadow-[0_1px_0_rgba(24,24,27,0.06)]'
  else if (message.private) bubble = 'bg-amber-50 text-amber-950 border border-amber-200'
  else if (isBot) bubble = 'bg-zinc-200/70 text-zinc-900'
  const corner = last ? (fromCustomer ? 'rounded-bl-md' : 'rounded-br-md') : ''
  const label = message.private ? 'Nota interna' : chatAuthorLabel(message)
  return (
    <div className={`flex ${fromCustomer ? 'justify-start' : 'justify-end'} ${first ? 'mt-3' : 'mt-0.5'}`}>
      <div className={`max-w-[85%] rounded-2xl px-3 pb-1.5 pt-2 sm:max-w-[68%] ${bubble} ${corner}`}>
        {first && !fromCustomer && (
          <p className={`mb-0.5 flex items-center gap-1 text-[11px] font-bold ${dark ? 'text-white/70' : 'text-zinc-500'}`}>
            {isBot && <Bot className="h-3 w-3" />}{label}
          </p>
        )}
        {message.text && (
          <p className="whitespace-pre-wrap break-words text-[15px] leading-snug"><FormattedText text={message.text} /></p>
        )}
        {message.attachments?.map((attachment) => (
          <ChatMessageAttachment key={`${message.id}-${attachment.index}`} attachment={attachment} messageId={message.id} reference={reference} />
        ))}
        <p className={`-mb-0.5 mt-0.5 flex items-center justify-end gap-1 text-[10.5px] font-medium tabular-nums ${dark ? 'text-white/60' : 'text-zinc-400'}`}>
          {message.failed && <span className="font-bold text-red-500">No entregado</span>}
          {formatChatTime(message.at)}
          {!fromCustomer && <DeliveryTicks status={message.failed ? 'failed' : message.status} light={dark} />}
        </p>
      </div>
    </div>
  )
}

const MessageBubble: React.FC<{ message: ChatMessage; reference: ChatReference }> = ({ message, reference }) => {
  if (message.author === 'sistema') {
    return <p className="mx-auto max-w-[85%] py-1 text-center text-[11px] font-medium text-zinc-400">{message.text}</p>
  }
  const fromCustomer = message.author === 'cliente'
  const isBot = message.author === 'bot'
  let bubble = 'bg-zinc-900 text-white rounded-br-md'
  if (fromCustomer) bubble = 'bg-white text-zinc-900 border border-zinc-200 rounded-bl-md'
  else if (message.private) bubble = 'bg-amber-50 text-amber-950 border border-amber-200 rounded-br-md'
  else if (isBot) bubble = 'bg-zinc-100 text-zinc-900 border border-zinc-200 rounded-br-md'
  const meta = fromCustomer || isBot ? 'text-zinc-500' : message.private ? 'text-zinc-500' : 'text-white/70'

  return (
    <div className={`flex ${fromCustomer ? 'justify-start' : 'justify-end'}`}>
      <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 sm:max-w-[70%] ${bubble}`}>
        <p className={`mb-1 flex items-center gap-1 text-xs font-bold ${
          fromCustomer || isBot || message.private ? 'text-zinc-500' : 'text-white/80'
        }`}>
          {isBot ? <Bot className="h-3 w-3" /> : fromCustomer ? <User className="h-3 w-3" /> : null}
          {message.private ? 'Nota interna' : chatAuthorLabel(message)}
        </p>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed"><FormattedText text={message.text} /></p>
        {message.attachments?.map((attachment) => (
          <ChatMessageAttachment
            key={`${message.id}-${attachment.index}`}
            attachment={attachment}
            messageId={message.id}
            reference={reference}
          />
        ))}
        <p className={`mt-1 text-right text-[11px] font-medium ${meta}`}>
          {message.failed && <span className="mr-2 font-bold text-red-500">No entregado</span>}
          {formatChatTime(message.at)}
        </p>
      </div>
    </div>
  )
}

export const ClientChat: React.FC<ClientChatProps> = ({
  telefono,
  citaId,
  nombre = '',
  onBack,
  backLabel = 'Volver',
}) => {
  const { setNavHidden } = usePos()
  const { refresh: refreshAttention, refreshAppointments: refreshAppointmentAttention } = useChatAttention()
  const canReply = tienePermiso('chat:responder')
  // Diseño de chat enriquecido (palomitas, agrupación, botón de bajar): solo administrador por ahora.
  const rich = esAdmin()
  const [showJump, setShowJump] = useState(false)
  const [unseenCount, setUnseenCount] = useState(0)
  const lastSeenCount = useRef(0)
  const [view, setView] = useState<ChatView | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [selectedFileUrl, setSelectedFileUrl] = useState('')
  const [undoDraft, setUndoDraft] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [recording, setRecording] = useState(false)
  const [sendError, setSendError] = useState('')
  const [notice, setNotice] = useState('')
  const [managerWindowClosed, setManagerWindowClosed] = useState(false)
  const [closedAppointmentWindow, setClosedAppointmentWindow] = useState<{desde: string; hasta: string} | null>(null)
  const [now, setNow] = useState(Date.now())
  const [serverClockOffset, setServerClockOffset] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const inFlight = useRef(false)
  const olderLoaded = useRef(false)
  const stickToBottom = useRef(true)
  const preserveScroll = useRef<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const draftInput = useRef<HTMLTextAreaElement>(null)
  const mediaRecorder = useRef<MediaRecorder | null>(null)
  const mediaStream = useRef<MediaStream | null>(null)
  const recordingParts = useRef<Blob[]>([])
  const fileSelectionVersion = useRef(0)
  const isMounted = useRef(true)
  const attachmentReference = useMemo<ChatReference>(() => (
    citaId ? { citaId } : { telefono: telefono || '' }
  ), [citaId, telefono])

  useEffect(() => {
    setNavHidden(true)
    return () => setNavHidden(false)
  }, [setNavHidden])

  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
      mediaRecorder.current?.stop()
      mediaStream.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    if (!selectedFile) {
      setSelectedFileUrl('')
      return
    }
    const url = URL.createObjectURL(selectedFile)
    setSelectedFileUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedFile])

  const load = useCallback(async (initial = false) => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      const data = citaId
        ? await getChatPorCita(citaId)
        : telefono
          ? await getChat(telefono)
          : null
      if (!data) throw new Error('No se pudo identificar la conversación.')
      setView(data)
      setMessages((current) => mergeChatMessages(initial ? [] : current, data.messages))
      if (!olderLoaded.current) setHasMore(data.hasMore)
      setError('')
      setManagerWindowClosed(false)
      setClosedAppointmentWindow(null)
      const receivedAt = Date.now()
      setNow(receivedAt)
      const serverNow = Date.parse(data.servidorAhora || '')
      if (Number.isFinite(serverNow)) setServerClockOffset(serverNow - receivedAt)
    } catch (cause) {
      const failure = cause as Error & {
        errorCode?: string
        ventana?: {desde: string; hasta: string} | null
      }
      setError(failure instanceof Error ? failure.message : 'No se pudo cargar el chat.')
      if (failure.errorCode === 'fuera_de_ventana') {
        setManagerWindowClosed(true)
        setClosedAppointmentWindow(failure.ventana || null)
        setView(null)
        setMessages([])
        setHasMore(false)
      }
    } finally {
      inFlight.current = false
      if (initial) setLoading(false)
    }
  }, [citaId, telefono])

  useEffect(() => {
    olderLoaded.current = false
    stickToBottom.current = true
    setLoading(true)
    setMessages([])
    void load(true)
    const timer = window.setInterval(() => {
      if (!document.hidden) void load()
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => {
    const windowStart = view?.ventana?.desde
    const windowEnd = view?.ventana?.hasta
    if (!citaId || !windowEnd) return
    const closesAt = Date.parse(windowEnd)
    if (!Number.isFinite(closesAt)) return
    const timer = window.setTimeout(
      () => {
        setManagerWindowClosed(true)
        setClosedAppointmentWindow({ desde: windowStart || '', hasta: windowEnd })
        setView(null)
        setMessages([])
        setHasMore(false)
        setError('')
        setSendError('')
        void load()
      },
      Math.max(0, closesAt - (Date.now() + serverClockOffset) + 1),
    )
    return () => window.clearTimeout(timer)
  }, [citaId, load, serverClockOffset, view?.ventana?.desde, view?.ventana?.hasta])

  // Mantiene la vista abajo cuando llegan mensajes, salvo que el usuario esté
  // leyendo mensajes anteriores; al cargar anteriores conserva la posición.
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    if (preserveScroll.current !== null) {
      element.scrollTop = element.scrollHeight - preserveScroll.current
      preserveScroll.current = null
    } else if (stickToBottom.current) {
      element.scrollTop = element.scrollHeight
    }
  }, [messages])

  const onScroll = () => {
    const element = scroller.current
    if (!element) return
    stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    if (rich) {
      setShowJump(!stickToBottom.current)
      if (stickToBottom.current) { setUnseenCount(0); lastSeenCount.current = messages.length }
    }
  }

  // Mensajes nuevos del cliente mientras el administrador lee más arriba.
  useEffect(() => {
    if (!rich) return
    if (stickToBottom.current) { lastSeenCount.current = messages.length; setUnseenCount(0); return }
    const nuevos = messages.slice(lastSeenCount.current).filter((message) => message.author === 'cliente').length
    setUnseenCount(nuevos)
  }, [messages, rich])

  const jumpToBottom = () => {
    const element = scroller.current
    if (!element) return
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    stickToBottom.current = true
    setShowJump(false); setUnseenCount(0); lastSeenCount.current = messages.length
  }

  const loadOlder = async () => {
    const oldest = messages[0]
    if (!oldest || loadingOlder) return
    setLoadingOlder(true)
    try {
      const data = citaId
        ? await getChatPorCita(citaId, oldest.id)
        : telefono
          ? await getChat(telefono, oldest.id)
          : null
      if (!data) throw new Error('No se pudo identificar la conversación.')
      olderLoaded.current = true
      const element = scroller.current
      preserveScroll.current = element ? element.scrollHeight - element.scrollTop : null
      setMessages((current) => mergeChatMessages(current, data.messages))
      setHasMore(data.hasMore)
    } catch (cause) {
      const failure = cause as Error & {
        errorCode?: string
        ventana?: {desde: string; hasta: string} | null
      }
      setError(failure instanceof Error ? failure.message : 'No se pudieron cargar mensajes anteriores.')
      if (failure.errorCode === 'fuera_de_ventana') {
        setManagerWindowClosed(true)
        setClosedAppointmentWindow(failure.ventana || null)
        setView(null)
        setMessages([])
        setHasMore(false)
      }
    } finally {
      setLoadingOlder(false)
    }
  }

  const send = async () => {
    const content = draft.trim()
    if ((!content && !selectedFile) || sending) return
    setSending(true)
    setSendError('')
    setNotice('')
    try {
      const result = selectedFile
        ? await enviarArchivoChat(attachmentReference, selectedFile, content)
        : citaId
          ? await enviarChatPorCita(citaId, content)
          : telefono
            ? await enviarMensajeChat(telefono, content)
            : null
      if (!result) throw new Error('No se pudo identificar la conversación.')
      setDraft('')
      setUndoDraft(null)
      setSelectedFile(null)
      stickToBottom.current = true
      if (result.message) setMessages((current) => mergeChatMessages(current, [result.message as ChatMessage]))
      if (result.warning) setNotice(result.warning)
      refreshAttention()
      refreshAppointmentAttention()
      void load()
    } catch (cause) {
      const failure = cause as Error & {
        code?: string
        errorCode?: string
        ventana?: {desde: string; hasta: string} | null
      }
      setSendError(failure.message || 'No se pudo enviar el mensaje.')
      if (failure.code === 'ventana_cerrada') void load()
      if (failure.errorCode === 'fuera_de_ventana') {
        setManagerWindowClosed(true)
        setClosedAppointmentWindow(failure.ventana || null)
        setView(null)
        setMessages([])
        setHasMore(false)
      }
    } finally {
      setSending(false)
    }
  }

  const selectFile = async (file: File | undefined) => {
    if (!file) return
    const selectionVersion = fileSelectionVersion.current + 1
    fileSelectionVersion.current = selectionVersion
    setSelectedFile(null)
    setSendError('Validando el archivo…')
    const validation = await validateChatUploadFile(file)
    if (!isMounted.current || selectionVersion !== fileSelectionVersion.current) return
    if (validation) {
      setSendError(validation)
      return
    }
    setSendError('')
    setSelectedFile(file)
  }

  const startVoiceRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setSendError('Este navegador no permite grabar audio. Adjunta una nota de voz desde tu dispositivo.')
      return
    }
    let stream: MediaStream | null = null
    let failedForSize = false
    let recordingBytes = 0
    try {
      const activeStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream = activeStream
      if (!isMounted.current) {
        activeStream.getTracks().forEach((track) => track.stop())
        return
      }
      const mimeType = chooseVoiceRecordingMimeType((mime) => MediaRecorder.isTypeSupported(mime))
      const recorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined)
      mediaStream.current = activeStream
      mediaRecorder.current = recorder
      recordingParts.current = []
      recorder.ondataavailable = (event) => {
        if (!isMounted.current) return
        if (event.data.size > 0 && !failedForSize) {
          recordingBytes += event.data.size
          if (recordingBytes > 16 * 1024 * 1024) {
            failedForSize = true
            recordingParts.current = []
            setSendError('La nota de voz supera el límite de 16 MB. Graba un audio más corto.')
            if (recorder.state === 'recording') recorder.stop()
            return
          }
          recordingParts.current.push(event.data)
        }
      }
      recorder.onerror = () => {
        activeStream.getTracks().forEach((track) => track.stop())
        mediaStream.current = null
        mediaRecorder.current = null
        if (isMounted.current) {
          setRecording(false)
          setSendError('No se pudo grabar la nota de voz.')
        }
      }
      recorder.onstop = () => {
        activeStream.getTracks().forEach((track) => track.stop())
        mediaStream.current = null
        mediaRecorder.current = null
        if (!isMounted.current) return
        if (failedForSize) {
          setRecording(false)
          return
        }
        const type = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(recordingParts.current, { type })
        const file = new File([blob], `nota-de-voz.${voiceRecordingExtension(type)}`, { type })
        void validateChatUploadFile(file).then((validation) => {
          if (!isMounted.current) return
          if (validation) setSendError(validation)
          else {
            setSendError('')
            setSelectedFile(file)
          }
          setRecording(false)
        })
      }
      recorder.start(1000)
      setSendError('')
      setRecording(true)
    } catch {
      stream?.getTracks().forEach((track) => track.stop())
      mediaStream.current = null
      mediaRecorder.current = null
      if (isMounted.current) {
        setRecording(false)
        setSendError('No se pudo abrir el micrófono. Revisa el permiso del navegador e intenta de nuevo.')
      }
    }
  }

  const stopVoiceRecording = () => {
    if (mediaRecorder.current?.state === 'recording') mediaRecorder.current.stop()
  }

  const displayName = view?.cliente.nombre || nombre || 'Cliente'
  const displayPhone = view?.cliente.telefono || telefono
  const windowState = view?.window
  const attention = view?.attention
  const groups = groupChatByDay(messages)

  return (
    <div className={`relative flex h-full min-h-0 flex-col ${rich ? 'bg-zinc-100' : 'bg-zinc-50'}`}>
      <header className="shrink-0 border-b border-zinc-200 bg-white px-4 pb-3 pt-3">
        <button type="button" onClick={onBack} className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-2 px-2 py-2 text-sm font-bold text-zinc-500 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
          <ArrowLeft className="h-4 w-4" /> {backLabel}
        </button>
        <div className="flex items-center gap-3">
          <div className="rounded-full flex h-10 w-10 shrink-0 items-center justify-center bg-zinc-900 text-sm font-bold text-white">
            {rich && displayName.trim()
              ? displayName.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('')
              : <User className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="line-clamp-2 break-words text-lg font-bold leading-tight text-zinc-900">{displayName}</h1>
            {displayPhone && (
              <p className="flex items-center gap-1 text-xs font-medium text-zinc-500">
                <Phone className="h-3 w-3" />{displayPhone}
              </p>
            )}
          {view?.conversation && windowState && (
            <span className={`mt-1 inline-block rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              windowState.open ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-zinc-200 bg-zinc-100 text-zinc-600'
            }`}>
              {windowState.open ? `Abierta ${windowUntilLabel(windowState.closesAt, now)}` : 'Ventana cerrada'}
            </span>
          )}
          </div>
        </div>
        {attention?.needsAttention && (
          <div role="status" className="rounded-xl mt-3 flex items-start gap-2 border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            <span className="rounded-full mt-1 h-2.5 w-2.5 shrink-0 bg-red-500" aria-hidden="true" />
            <span>
              {attention.label}{attention.since ? ` · ${relativeChatTime(attention.since, now)}` : ''}.
              {' '}Se marca como atendido en cuanto alguien del equipo responde.
            </span>
          </div>
        )}
        {view?.botPause?.active && (
          <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
            <PauseCircle className="h-3.5 w-3.5" />
            Bot en pausa por la respuesta del equipo (aprox. {windowUntilLabel(view.botPause.until, now)})
          </p>
        )}
      </header>

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
        {managerWindowClosed ? (
          <p role="status" className="rounded-xl mx-auto mt-8 max-w-md border border-red-200 bg-red-50 px-4 py-4 text-sm font-semibold leading-6 text-zinc-900">
            <Lock className="mr-2 inline h-4 w-4 align-text-bottom" />
            {closedAppointmentWindow
              ? `Terminó la ventana de atención de esta cita. El acceso cerró a las ${formatTimeMexico(closedAppointmentWindow.hasta)}.`
              : 'El chat solo se puede abrir dentro de la hora anterior y posterior a una cita activa de hoy.'}
          </p>
        ) : loading ? (
          <p className="flex items-center justify-center gap-2 py-10 text-sm font-medium text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando conversación...
          </p>
        ) : error && !view ? (
          <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-zinc-900">{error}</p>
        ) : !view?.conversation ? (
          <div className="mx-auto max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 text-left">
            <p className="text-sm font-bold text-zinc-900">Sin conversación de WhatsApp</p>
            <p className="mt-1 text-sm text-zinc-500">Este cliente todavía no le ha escrito al WhatsApp de UMBRA.</p>
          </div>
        ) : (
          <div className={`mx-auto max-w-3xl ${rich ? '' : 'space-y-2'}`}>
            {hasMore && (
              <div className="flex justify-center pb-2">
                  <button type="button" onClick={loadOlder} disabled={loadingOlder}
                  className="rounded-full min-h-11 border border-zinc-200 bg-white px-4 py-2 text-xs font-bold text-zinc-900 hover:bg-zinc-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900">
                  {loadingOlder ? 'Cargando...' : 'Ver mensajes anteriores'}
                </button>
              </div>
            )}
            {messages.length === 0 && <p className="py-10 text-center text-sm text-zinc-400">No hay mensajes.</p>}
            {groups.map((group) => (
              <section key={group.key} className={rich ? '' : 'space-y-2'}>
                <div className={`flex justify-center py-2 ${rich ? 'sticky top-0 z-10' : ''}`}>
                  <span className={`rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] font-bold text-zinc-500 ${rich ? 'shadow-sm' : ''}`}>
                    {chatDayLabel(group.messages[0]?.at ?? null, now) || 'Sin fecha'}
                  </span>
                </div>
                 {group.messages.map((message, index) => {
                   if (!rich) return <MessageBubble key={message.id} message={message} reference={attachmentReference} />
                   const previous = group.messages[index - 1]
                   const next = group.messages[index + 1]
                   const sameAs = (other?: ChatMessage) => Boolean(other) && other!.author === message.author
                     && other!.private === message.private && other!.author !== 'sistema'
                     && Math.abs(Date.parse(other!.at || '0') - Date.parse(message.at || '0')) < 5 * 60_000
                   return (
                     <RichMessageBubble key={message.id} message={message} reference={attachmentReference}
                       first={!sameAs(previous)} last={!sameAs(next)} />
                   )
                 })}
              </section>
            ))}
            {error && <p className="rounded-xl border border-zinc-200 bg-white p-3 text-xs font-semibold text-zinc-900">Sin conexión con el chat: {error}</p>}
          </div>
        )}
      </div>

      {rich && showJump && (
        <div className="pointer-events-none relative">
          <button
            type="button"
            onClick={jumpToBottom}
            aria-label={unseenCount ? `Bajar a ${unseenCount} mensajes nuevos` : 'Bajar al último mensaje'}
            className="pointer-events-auto absolute -top-14 right-4 flex h-11 min-w-11 items-center justify-center gap-1 rounded-full border border-zinc-200 bg-white px-3 text-zinc-800 shadow-md hover:bg-zinc-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
          >
            {unseenCount > 0 && <span className="rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">{unseenCount}</span>}
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
      )}

      {view?.conversation && (
        <footer className="shrink-0 border-t border-zinc-200 bg-white px-3 pt-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <div className="mx-auto max-w-3xl">
            {(sendError || notice) && (
              <p role="alert" className={`rounded-xl mb-2 border px-3 py-2 text-xs font-semibold ${sendError ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                {sendError || notice}
              </p>
            )}
            {!canReply ? (
              <p className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-3 text-xs font-semibold text-zinc-500">
                <Lock className="h-4 w-4" /> Tu rol puede leer este chat, pero no responder.
              </p>
            ) : windowState && !windowState.open ? (
              <p className="rounded-xl flex items-start gap-2 border border-zinc-200 bg-zinc-100 px-3 py-3 text-xs font-semibold text-zinc-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {closedWindowNotice(windowState.lastIncomingAt, now)}
              </p>
            ) : (
              <>
                {selectedFile && (
                    <div className="rounded-xl mb-2 flex items-center gap-3 border border-red-200 bg-red-50 px-3 py-2">
                    {selectedFileUrl && selectedFile.type.startsWith('image/')
                      ? <img src={selectedFileUrl} alt="Vista previa del archivo" className="h-14 w-14 object-cover" />
                      : selectedFileUrl && selectedFile.type.startsWith('audio/')
                        ? <audio controls src={selectedFileUrl} className="min-w-0 flex-1" aria-label="Vista previa de nota de voz" />
                        : <p className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-800">{selectedFile.name}</p>}
                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      aria-label="Quitar archivo adjunto"
                      className="inline-flex min-h-11 min-w-11 items-center justify-center text-zinc-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <Trash2 className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                )}
                {recording && (
                  <p role="status" className="rounded-xl mb-2 flex items-center justify-between border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                    Grabando nota de voz
                    <button
                      type="button"
                      onClick={stopVoiceRecording}
                      className="inline-flex min-h-11 items-center gap-2 px-2 underline focus-visible:outline focus-visible:outline-2"
                    >
                      <Square className="h-4 w-4" aria-hidden="true" /> Terminar
                    </button>
                  </p>
                )}
                <form onSubmit={(event) => { event.preventDefault(); void send() }}>
                  <input
                    ref={fileInput}
                    type="file"
                    accept={CHAT_UPLOAD_ACCEPT}
                    className="sr-only"
                    aria-label="Seleccionar archivo para adjuntar"
                    onChange={(event) => {
                      void selectFile(event.target.files?.[0])
                      event.currentTarget.value = ''
                    }}
                  />
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInput.current?.click()}
                        disabled={sending || recording}
                        aria-label="Adjuntar archivo"
                       className="rounded-xl inline-flex h-11 w-11 shrink-0 items-center justify-center border border-zinc-200 text-zinc-900 hover:bg-zinc-100 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      >
                        <Paperclip className="h-5 w-5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={recording ? stopVoiceRecording : () => { void startVoiceRecording() }}
                        disabled={sending || Boolean(selectedFile)}
                        aria-label={recording ? 'Terminar grabación' : 'Grabar nota de voz'}
                       className="rounded-xl inline-flex h-11 w-11 shrink-0 items-center justify-center border border-zinc-200 text-zinc-900 hover:bg-zinc-100 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      >
                        {recording ? <Square className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      {undoDraft !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(undoDraft)
                            setUndoDraft(null)
                            setNotice('Se restauró el texto anterior. No se ha enviado.')
                            draftInput.current?.focus()
                          }}
                          className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-zinc-900 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                        >
                          <Undo2 className="h-4 w-4" aria-hidden="true" />
                          Deshacer
                        </button>
                      )}
                      {canReply && (
                        <ChatAiAssistant
                          reference={attachmentReference}
                          text={draft}
                          onUse={(nextText) => {
                            setUndoDraft(draft)
                            setDraft(nextText)
                            setNotice('Borrador actualizado. Aún no se ha enviado.')
                            window.requestAnimationFrame(() => draftInput.current?.focus())
                          }}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex items-end gap-2">
                    <label htmlFor="chat-draft" className="sr-only">Escribe tu respuesta o el texto del archivo</label>
                    <textarea
                      ref={draftInput}
                      id="chat-draft"
                      value={draft}
                      onChange={(event) => {
                        setUndoDraft(null)
                        setDraft(event.target.value)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                          event.preventDefault()
                          void send()
                        }
                      }}
                      rows={Math.min(5, Math.max(1, draft.split('\n').length))}
                      maxLength={4000}
                      placeholder={selectedFile ? 'Agrega un texto al archivo…' : 'Escribe tu respuesta…'}
                      className="rounded-2xl min-h-[48px] min-w-0 flex-1 resize-none border border-zinc-200 bg-zinc-100 px-3 py-3 text-base text-zinc-900 focus:border-zinc-900 focus:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
                    />
                    <button
                      type="submit"
                      disabled={sending || (!draft.trim() && !selectedFile) || recording}
                      aria-label={selectedFile ? 'Enviar archivo por WhatsApp' : 'Enviar mensaje por WhatsApp'}
                      className="rounded-full flex h-12 w-12 shrink-0 items-center justify-center bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                    >
                      {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </footer>
      )}
    </div>
  )
}
