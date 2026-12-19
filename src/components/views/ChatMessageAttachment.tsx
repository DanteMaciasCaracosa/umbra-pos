import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, Expand, FileText, Loader2, MapPin, RotateCw, X } from 'lucide-react'
import type { ChatAttachment as ChatAttachmentInfo } from '../../types'
import { getChatAttachment, type ChatReference } from '../../utils/adminApi'

interface ChatMessageAttachmentProps {
  attachment: ChatAttachmentInfo
  messageId: number
  reference: ChatReference
}

function formatSize(bytes: number | null) {
  if (!Number.isSafeInteger(bytes) || bytes === null || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function mediaKind(attachment: ChatAttachmentInfo) {
  const type = attachment.type.toLowerCase()
  const mime = attachment.contentType.toLowerCase()
  if (type === 'location' || (attachment.latitude !== undefined && attachment.longitude !== undefined)) return 'location'
  if (type === 'sticker' || type === 'image' || mime.startsWith('image/')) return 'image'
  if (type === 'video' || mime.startsWith('video/')) return 'video'
  if (type === 'audio' || mime.startsWith('audio/')) return 'audio'
  return 'document'
}

export const ChatMessageAttachment: React.FC<ChatMessageAttachmentProps> = ({
  attachment,
  messageId,
  reference,
}) => {
  const container = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [visible, setVisible] = useState(false)
  const [objectUrl, setObjectUrl] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [retry, setRetry] = useState(0)
  const kind = mediaKind(attachment)

  useEffect(() => {
    const element = container.current
    if (!element) return
    if (!('IntersectionObserver' in window)) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '160px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || kind === 'location') return
    let cancelled = false
    let url = ''
    setLoading(true)
    setError('')
    void getChatAttachment(reference, messageId, attachment.index)
      .then((blob) => {
        url = URL.createObjectURL(blob)
        if (cancelled) URL.revokeObjectURL(url)
        else setObjectUrl(url)
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'No se pudo abrir el archivo.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [attachment.index, kind, messageId, reference, retry, visible])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (expanded && !element.open) element.showModal()
    if (!expanded && element.open) element.close()
  }, [expanded])

  useEffect(() => () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }, [objectUrl])

  const label = attachment.fileName || (
    kind === 'image' ? 'Imagen' : kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : 'Archivo'
  )
  const size = formatSize(attachment.size)

  if (kind === 'location' && attachment.latitude !== undefined && attachment.longitude !== undefined) {
    const location = `${attachment.latitude},${attachment.longitude}`
    return (
      <div ref={container} className="mt-2 flex max-w-sm items-center gap-3 border-l-4 border-red-600 bg-white px-3 py-3 text-sm text-zinc-800">
        <MapPin className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">Ubicación compartida</p>
          <p className="truncate text-xs text-zinc-600">{location}</p>
        </div>
        <a
          href={`geo:${location}?q=${encodeURIComponent(location)}`}
          className="inline-flex min-h-11 shrink-0 items-center px-2 text-xs font-bold text-red-600 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Abrir
        </a>
      </div>
    )
  }

  return (
    <div ref={container} className="mt-2 max-w-sm border-l-4 border-zinc-300 bg-white p-2">
      {loading && (
        <p role="status" aria-busy="true" className="flex min-h-20 items-center justify-center gap-2 text-xs font-semibold text-zinc-600">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Cargando adjunto…
        </p>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 text-xs font-semibold text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => { setObjectUrl(''); setRetry((current) => current + 1) }}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 px-2 underline focus-visible:outline focus-visible:outline-2"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" /> Reintentar
          </button>
        </div>
      )}
      {!loading && !error && objectUrl && kind === 'image' && (
        <>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={`Ampliar ${label}`}
            className="group relative block min-h-16 w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            <img src={objectUrl} alt={label} loading="lazy" className="max-h-64 w-auto max-w-full object-contain" />
            <span className="absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center bg-zinc-950/80 text-white" aria-hidden="true">
              <Expand className="h-4 w-4" />
            </span>
          </button>
          {expanded && (
            <dialog
              ref={dialog}
              onClose={() => setExpanded(false)}
              onClick={(event) => { if (event.target === event.currentTarget) setExpanded(false) }}
              aria-label={`Vista ampliada: ${label}`}
              className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-zinc-950 p-4 text-white backdrop:bg-zinc-950/95"
            >
              <div className="flex h-full flex-col items-center justify-center gap-4">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setExpanded(false)}
                  className="absolute right-4 top-4 inline-flex min-h-11 min-w-11 items-center justify-center border border-white/50 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                  <span className="sr-only">Cerrar imagen</span>
                </button>
                <img src={objectUrl} alt={label} className="max-h-[85dvh] max-w-full object-contain" />
                <p className="text-sm">{label}</p>
              </div>
            </dialog>
          )}
        </>
      )}
      {!loading && !error && objectUrl && kind === 'video' && (
        <video controls preload="none" src={objectUrl} aria-label={label} className="max-h-64 w-full bg-black" />
      )}
      {!loading && !error && objectUrl && kind === 'audio' && (
        <audio controls preload="none" src={objectUrl} aria-label={label} className="w-full" />
      )}
      {!loading && !error && objectUrl && kind === 'document' && (
        <a
          href={objectUrl}
          download={label}
          className="flex min-h-12 items-center gap-3 px-2 text-sm font-semibold text-zinc-900 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <FileText className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {size && <span className="text-xs text-zinc-500">{size}</span>}
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        </a>
      )}
      {!visible && kind !== 'location' && (
        <p className="flex min-h-16 items-center gap-2 text-xs font-semibold text-zinc-600">
          <FileText className="h-4 w-4" aria-hidden="true" /> {label}
        </p>
      )}
    </div>
  )
}
