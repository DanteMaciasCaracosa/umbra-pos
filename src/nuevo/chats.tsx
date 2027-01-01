import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChatInboxItem, ChatMessage, ChatView } from '../types'
import { ChatMessageAttachment } from '../components/views/ChatMessageAttachment'
import { useChatAttention } from '../context/ChatAttentionContext'
import {
  abrirEventosChat, deshacerChatInboxAtendido, enviarArchivoChat, enviarChatPorCita, enviarMensajeChat, getChat, getChatInbox, getChatPorCita, marcarChatInboxAtendido, type ChatReference,
} from '../utils/adminApi'
import { esAdmin, tienePermiso } from '../utils/adminAuth'
import { chatDayLabel, formatChatTime, groupChatByDay, mergeChatMessages, parseWhatsappFormatting, relativeChatTime, windowUntilLabel } from '../utils/chat'
import { agregarPagina, bandejaInicial, coincideConFiltro, guardarBandeja, recordarApertura, refrescarBandeja, type BandejaChat } from '../utils/chatInbox'
import { CHAT_UPLOAD_ACCEPT, chooseVoiceRecordingMimeType, validateChatUploadFile, voiceRecordingExtension } from '../utils/chatMedia'
import { getMexicoDateKey } from '../utils/formatting'
import { AyudaIA } from './AyudaIA'
import { Piden, olvidaAtendidos, recuerdaAtendido, yaAtendido } from './atencion'
import { Activa, Avatar, Buscador, Cargando, Chip, Cabeza, Falla, Redondo, Vacio, mensajeDe, refresca, useAccion, useAhora, useNav } from './base'
import { Icono } from './iconos'
import { enlaceTel, hora, larga, telefonoCorto } from './reglas'

type Filtro = 'todas' | 'sin-leer' | 'por-atender'
const FILTROS: Array<[Filtro, string]> = [['todas', 'Todos'], ['sin-leer', 'No leídos'], ['por-atender', 'Atención']]
const QUIEN: Record<string, string> = { bot: 'Asistente: ', equipo: 'Equipo: ' }

export const Chats: React.FC = () => {
  const { ir } = useNav()
  // El gerente solo ve los chats de citas de hoy dentro de su horario, sin teléfonos, y busca por nombre.
  const admin = esAdmin()
  const activa = React.useContext(Activa)
  const { refresh, refreshAppointments } = useChatAttention()
  const ahora = useAhora(30_000)
  const [bandeja, setBandeja] = useState<BandejaChat | null>(bandejaInicial)
  const [hallados, setHallados] = useState<BandejaChat | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [texto, setTexto] = useState('')
  const [error, setError] = useState('')
  const [cargaMas, setCargaMas] = useState(false)
  const [vivo, setVivo] = useState(false)
  const busca = texto.trim()
  const r = useRef({ busca, enCurso: false, otra: false, activa })
  r.current.busca = busca
  r.current.activa = activa
  const pide = useCallback(async (fresco = true): Promise<void> => {
    const s = r.current
    if (s.enCurso) { s.otra = true; return }
    s.enCurso = true
    const q = s.busca
    try {
      const d = await getChatInbox(1, { query: q, fresco })
      if (d.actualizando) s.otra = true
      if (q === r.current.busca) {
        if (q) setHallados({ items: d.items, page: d.page, hasMore: d.hasMore })
        else { setBandeja((previa) => refrescarBandeja(esAdmin() ? previa : null, d)); if (fresco && !d.actualizando) olvidaAtendidos() }
        setError('')
      }
    } catch (causa) { if (q === r.current.busca) setError(mensajeDe(causa, 'No se pudieron cargar los chats.')) } finally {
      s.enCurso = false
      if (s.otra) { s.otra = false; if (r.current.activa) queueMicrotask(() => { void pide() }) }
    }
  }, [])
  useEffect(() => {
    setHallados(null)
    const t = window.setTimeout(() => { void pide(Boolean(busca)) }, busca ? 250 : 0)
    return () => window.clearTimeout(t)
  }, [busca, pide])
  useEffect(() => { if (bandeja) guardarBandeja(bandeja) }, [bandeja])
  useEffect(() => { if (activa) void pide(false) }, [activa, pide])
  useEffect(() => {
    if (!activa) return
    const revisa = () => { if (!document.hidden && !vivo) void pide() }
    const t = window.setInterval(revisa, 8_000)
    document.addEventListener('visibilitychange', revisa)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', revisa) }
  }, [activa, vivo, pide])
  // Aviso en vivo del servidor: si no está disponible, basta la consulta periódica.
  useEffect(() => {
    if (!activa) return
    let fin = false
    let sinCanal = false
    let control: AbortController | null = null
    let espera: number | null = null
    let ms = 1_000
    const conecta = async () => {
      if (fin || sinCanal || document.hidden) return
      control = new AbortController()
      try {
        const resp = await abrirEventosChat(control.signal)
        if (!resp.ok || !resp.body) throw new globalThis.Error('sin canal')
        const lector = resp.body.getReader()
        const lee = new TextDecoder()
        let resto = ''
        ms = 1_000
        while (!fin && !sinCanal) {
          const { value, done } = await lector.read()
          if (done) break
          resto += lee.decode(value, { stream: true })
          const bloques = resto.split(/\r?\n\r?\n/)
          resto = bloques.pop() || ''
          for (const b of bloques) {
            const datos = b.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('')
            let tipo = ''
            try { tipo = String(JSON.parse(datos).tipo || '') } catch { continue }
            if (tipo === 'canal_sin_webhook') { sinCanal = true; break }
            if (tipo === 'canal_listo') { setVivo(true); void pide(); continue }
            void pide(); refresh(); refreshAppointments(); refresca('atencion')
          }
        }
        if (sinCanal) { control.abort(); return }
        throw new globalThis.Error('se cerró')
      } catch {
        if (fin || sinCanal || document.hidden) return
        setVivo(false)
        espera = window.setTimeout(() => { void conecta() }, ms)
        ms = Math.min(30_000, ms * 2)
      }
    }
    const alVer = () => {
      if (espera !== null) window.clearTimeout(espera)
      if (document.hidden) { control?.abort(); setVivo(false) } else void conecta()
    }
    document.addEventListener('visibilitychange', alVer)
    void conecta()
    return () => { fin = true; control?.abort(); if (espera !== null) window.clearTimeout(espera); document.removeEventListener('visibilitychange', alVer); setVivo(false) }
  }, [activa, pide, refresh, refreshAppointments])

  const visible = busca ? hallados : bandeja
  // Quien pide atención va siempre arriba, aunque su último mensaje sea de hace días.
  const piden = useContext(Piden)
  // Lo que quedó cargado más abajo puede ser viejo: si ya no está entre quienes piden atención, no se marca.
  const todos = (visible?.items || []).map((x) => (x.attention.needsAttention && !piden.some((y) => y.conversationId === x.conversationId)
    ? { ...x, attention: { needsAttention: false, reason: null, label: null, since: null } } : x))
  const arriba = busca || filtro === 'sin-leer' ? [] : piden
  const items = filtro === 'por-atender' && !busca ? [] : todos.filter((x) => coincideConFiltro(x, filtro) && !arriba.some((y) => y.conversationId === x.conversationId))
  const cuenta = { todas: 0, 'sin-leer': todos.filter((x) => x.unread).length, 'por-atender': busca ? todos.filter((x) => x.attention.needsAttention).length : piden.length }
  const mas = useCallback(async () => {
    if (!visible?.hasMore || cargaMas) return
    setCargaMas(true)
    const q = busca
    try {
      const d = await getChatInbox(visible.page + 1, { query: q })
      if (q !== r.current.busca) return
      if (q) setHallados((x) => agregarPagina(x, d)); else setBandeja((x) => agregarPagina(x, d))
    } catch (causa) { setError(mensajeDe(causa, 'No se pudieron cargar más chats.')) } finally { setCargaMas(false) }
  }, [busca, cargaMas, visible])
  const fondo = useRef<HTMLDivElement>(null)
  const auto = Boolean(visible?.hasMore) && !busca && filtro === 'todas' && !error
  useEffect(() => {
    const e = fondo.current
    if (!auto || cargaMas || !e || typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) void mas() }, { root: e.closest('main'), rootMargin: '0px 0px 700px 0px' })
    o.observe(e)
    return () => o.disconnect()
  }, [auto, cargaMas, mas])
  const abre = (x: ChatInboxItem) => {
    if (admin ? !x.telefono : !x.citaId) return
    recordarApertura(x.conversationId, 0)
    const leido = (b: BandejaChat | null) => b && { ...b, items: b.items.map((y) => (y.conversationId === x.conversationId ? { ...y, unread: false } : y)) }
    setBandeja(leido); setHallados(leido)
    ir({ s: 'chat', telefono: x.telefono || '', nombre: x.nombre, ...(admin ? {} : { citaId: x.citaId }) })
  }
  const renglon = (x: ChatInboxItem) => {
    const atiende = x.attention.needsAttention
    return (
      <button key={x.conversationId} type="button" onClick={() => abre(x)} className={`nv-chat ${x.unread ? 'nv-nuevo' : ''}`}>
        <span className="nv-chat-a"><Avatar nombre={x.nombre} l={54} />{atiende && <i><Icono n="asesor" t={13} color="#fff" /></i>}</span>
        <span className="nv-chat-t">
          <span><b>{x.nombre || telefonoCorto(x.telefono) || 'Sin nombre'}</b><time>{relativeChatTime(x.lastActivityAt, ahora)}</time></span>
          <span>{atiende ? <em>{x.attention.label || 'Pide atención'}</em> : <small>{x.lastMessage ? `${QUIEN[x.lastMessage.author] || ''}${x.lastMessage.text.replace(/\s+/g, ' ').replace(/[*_~]/g, '')}` : ''}</small>}{x.unread && <i aria-label="No leído" />}</span>
        </span>
      </button>
    )
  }
  return (
    <div className="nv-pan">
      <Cabeza titulo="Chats" />
      <div className="nv-busca">
        <Buscador valor={texto} cambia={setTexto} pista={admin ? 'Nombre o teléfono' : 'Nombre registrado'} />
        <div className="nv-chips nv-chips-0">{FILTROS.map(([id, t]) => <Chip key={id} on={filtro === id} onClick={() => setFiltro(id)}>{t}{cuenta[id] > 0 && <span className="nv-num">{cuenta[id]}</span>}</Chip>)}</div>
      </div>
      <main className="nv-chats">
        <Falla>{error}</Falla>
        {arriba.length > 0 && filtro === 'todas' && <h2 className="nv-chats-h">Piden atención</h2>}
        {arriba.map(renglon)}
        {arriba.length > 0 && items.length > 0 && <h2 className="nv-chats-h">Recientes</h2>}
        {!visible ? !error && <Cargando /> : items.length || arriba.length ? items.map(renglon) : <Vacio titulo={busca ? 'Sin resultados' : filtro === 'sin-leer' ? 'Todo leído' : filtro === 'por-atender' ? 'Nadie pide atención' : 'Sin chats'}>{busca ? (admin ? 'Revise el nombre o el teléfono.' : 'Revise el nombre.') : admin ? 'Los mensajes nuevos aparecerán aquí.' : 'Solo aparecen citas activas de hoy dentro de una hora de su horario.'}</Vacio>}
        <div ref={fondo} />
        {visible?.hasMore && !auto && <button type="button" className="nv-boton nv-texto-b" disabled={cargaMas} onClick={() => { void mas() }}>{cargaMas ? 'Cargando' : 'Ver más chats'}</button>}
      </main>
    </div>
  )
}

/** «Hoy», «Ayer» o el día completo; el año solo cuando no es el actual. */
const rotuloDia = (at: string, ahora: number): string => {
  const corto = chatDayLabel(at, ahora)
  if (corto === 'Hoy' || corto === 'Ayer') return corto
  const k = getMexicoDateKey(at)
  return `${larga(k)}${k.slice(0, 4) === getMexicoDateKey(new Date(ahora)).slice(0, 4) ? '' : ` de ${k.slice(0, 4)}`}`
}
const Formato: React.FC<{ t: string }> = ({ t }) => <>{parseWhatsappFormatting(t).map((x, i) => (x.bold ? <b key={i}>{x.text}</b> : x.italic ? <em key={i}>{x.text}</em> : x.strike ? <s key={i}>{x.text}</s> : <React.Fragment key={i}>{x.text}</React.Fragment>))}</>
const PALOMAS = { sent: ['listo', 'Enviado'], delivered: ['leido', 'Entregado'], read: ['leido', 'Leído'] } as const
// Sin texto propio, el servidor manda «📷 Imagen»: el archivo ya se ve en la burbuja.
const ROTULO_ADJUNTO = /^\p{Extended_Pictographic}\uFE0F?\s?\p{L}+$/u
const autorDe = (m: ChatMessage) => (m.private ? 'Nota interna' : m.author === 'bot' ? 'Asistente' : m.posRole === 'gerente' ? 'Gerente' : m.posRole === 'admin' ? '' : m.author === 'equipo' ? m.authorName || 'Equipo' : '')
const Globo: React.FC<{ m: ChatMessage; primero: boolean; ultimo: boolean; referencia: ChatReference }> = React.memo(({ m, primero, ultimo, referencia }) => {
  if (m.author === 'sistema') return <p className="nv-sistema">{m.text}</p>
  const yo = m.author !== 'cliente'
  const autor = primero && yo ? autorDe(m) : ''
  const estado = m.failed ? 'failed' : m.status
  const p = estado && estado !== 'failed' ? PALOMAS[estado] : null
  return (
    <div className={`nv-globo ${yo ? 'nv-yo' : ''} ${primero ? 'nv-prim' : ''} ${ultimo ? 'nv-ult' : ''} ${m.private ? 'nv-nota' : ''} ${m.author === 'bot' ? 'nv-bot' : ''}`}>
      {autor && <small>{autor}</small>}
      <div>
        {(m.attachments || []).map((x) => <span key={x.index} className="nv-adj"><ChatMessageAttachment attachment={x} messageId={m.id} reference={referencia} /></span>)}
        {m.text && !(m.attachments?.length && ROTULO_ADJUNTO.test(m.text)) && <p><Formato t={m.text} /></p>}
        <time>{formatChatTime(m.at)}{yo && p && <span role="img" aria-label={p[1]}><Icono n={p[0]} t={15} color={estado === 'read' ? '#53bdeb' : 'currentColor'} /></span>}</time>
      </div>
      {estado === 'failed' && <small className="nv-m-mal">No se entregó</small>}
    </div>
  )
})
Globo.displayName = 'Globo'

export const Chat: React.FC<{ telefono: string; nombre: string; citaId?: number }> = ({ telefono, nombre, citaId }) => {
  const { ir, avisa } = useNav()
  const activa = React.useContext(Activa)
  const { refresh, refreshAppointments } = useChatAttention()
  const ahora = useAhora(20_000)
  const referencia = useMemo<ChatReference>(() => (citaId ? { citaId } : { telefono }), [citaId, telefono])
  // El gerente abre el chat por la cita y solo dentro de su horario: al terminar, los mensajes se quitan de la pantalla.
  const [fuera, setFuera] = useState('')
  const desfase = useRef(0)
  const [vista, setVista] = useState<ChatView | null>(null)
  const [mensajes, setMensajes] = useState<ChatMessage[]>([])
  const [hayMas, setHayMas] = useState(false)
  const [error, setError] = useState('')
  const [borrador, setBorrador] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [aviso, setAviso] = useState('')
  const [grabando, setGrabando] = useState(0)
  const [bajar, setBajar] = useState(false)
  const [ayuda, setAyuda] = useState(false)
  const caja = useRef<HTMLElement>(null)
  const pegado = useRef(true)
  const conserva = useRef<number | null>(null)
  const antiguos = useRef(false)
  const pidiendo = useRef(false)
  const elegir = useRef<HTMLInputElement>(null)
  const campo = useRef<HTMLTextAreaElement>(null)
  const grabadora = useRef<MediaRecorder | null>(null)
  const vivo = useRef(true)
  const envio = useAccion()
  const viejos = useAccion()
  const atender = useAccion()
  const puede = tienePermiso('chat:responder')

  const cierra = useCallback((porque: string) => { setFuera(porque); setVista(null); setMensajes([]); setHayMas(false); setBorrador(''); setArchivo(null); setAyuda(false) }, [])
  const pideMensajes = useCallback((antes?: number) => (citaId ? getChatPorCita(citaId, antes) : getChat(telefono, antes)), [citaId, telefono])
  const carga = useCallback(async () => {
    if (pidiendo.current) return
    pidiendo.current = true
    try {
      const d: ChatView & { servidorAhora?: string } = await pideMensajes()
      if (!vivo.current) return
      const alla = Date.parse(d.servidorAhora || '')
      if (Number.isFinite(alla)) desfase.current = alla - Date.now()
      setFuera('')
      setVista(d)
      setMensajes((m) => mergeChatMessages(m, d.messages))
      if (!antiguos.current) setHayMas(d.hasMore)
      setError('')
    } catch (causa) {
      if (!vivo.current) return
      if ((causa as { errorCode?: string }).errorCode === 'fuera_de_ventana') { setError(''); cierra(mensajeDe(causa, 'El chat de esta cita ya no está disponible.')) }
      else setError(mensajeDe(causa, 'No se pudo cargar el chat.'))
    } finally { pidiendo.current = false }
  }, [pideMensajes, cierra])
  const hastaCuando = vista?.ventana?.hasta
  useEffect(() => {
    if (!citaId || !hastaCuando) return
    const falta = Date.parse(hastaCuando) - (Date.now() + desfase.current)
    if (!Number.isFinite(falta)) return
    const t = window.setTimeout(() => { cierra(`Terminó la ventana de atención de esta cita. El acceso cerró a las ${hora(hastaCuando)}.`) }, Math.max(0, falta) + 1)
    return () => window.clearTimeout(t)
  }, [citaId, hastaCuando, cierra])
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; if (grabadora.current?.state === 'recording') grabadora.current.stop() } }, [])
  useEffect(() => {
    if (!activa) return
    void carga()
    const revisa = () => { if (!document.hidden) void carga() }
    const t = window.setInterval(revisa, 5_000)
    document.addEventListener('visibilitychange', revisa)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', revisa) }
  }, [activa, carga])
  useLayoutEffect(() => {
    const e = caja.current
    if (!e) return
    if (conserva.current !== null) { e.scrollTop = e.scrollHeight - conserva.current; conserva.current = null } else if (pegado.current) e.scrollTop = e.scrollHeight
  }, [mensajes, aviso, archivo])
  // Al abrir el teclado o crecer el campo, la conversación sigue mostrando lo último.
  useEffect(() => {
    const e = caja.current
    if (!e || typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(() => { if (pegado.current) e.scrollTop = e.scrollHeight })
    o.observe(e)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!archivo) { setUrl(''); return }
    const u = URL.createObjectURL(archivo)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [archivo])
  useEffect(() => {
    if (!grabando) return
    const t = window.setInterval(() => setGrabando((n) => (n ? n + 1 : 0)), 1_000)
    return () => window.clearInterval(t)
  }, [grabando > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const e = campo.current
    if (!e) return
    e.style.height = 'auto'
    e.style.height = `${Math.min(132, e.scrollHeight)}px`
  }, [borrador])
  const alMover = () => {
    const e = caja.current
    if (!e) return
    pegado.current = e.scrollHeight - e.scrollTop - e.clientHeight < 80
    setBajar(!pegado.current)
  }
  const alFinal = () => { const e = caja.current; pegado.current = true; setBajar(false); e?.scrollTo({ top: e.scrollHeight, behavior: 'smooth' }) }
  const verAntes = () => viejos.haz(async () => {
    const d = await pideMensajes(mensajes[0]?.id)
    antiguos.current = true
    const e = caja.current
    conserva.current = e ? e.scrollHeight - e.scrollTop : null
    setMensajes((m) => mergeChatMessages(m, d.messages))
    setHayMas(d.hasMore)
  }, 'No se pudieron cargar los mensajes anteriores.')
  const escogeArchivo = async (f?: File) => {
    if (!f) return
    const mal = await validateChatUploadFile(f)
    if (!vivo.current) return
    setAviso(mal || '')
    if (!mal) setArchivo(f)
  }
  const envia = () => envio.haz(async () => {
    const t = borrador.trim()
    if (!t && !archivo) return
    try {
      const x = archivo ? await enviarArchivoChat(referencia, archivo, t) : citaId ? await enviarChatPorCita(citaId, t) : await enviarMensajeChat(telefono, t)
      if (!vivo.current) return
      setBorrador('')
      setArchivo(null)
      pegado.current = true
      if (x.message) setMensajes((m) => mergeChatMessages(m, [x.message as ChatMessage]))
      setAviso(x.warning || '')
    } finally { void carga() }
    refresh(); refreshAppointments(); refresca('atencion')
  }, 'No se pudo enviar el mensaje.')
  const graba = async () => {
    if (grabadora.current?.state === 'recording') { grabadora.current.stop(); return }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setAviso('Este navegador no permite grabar audio.'); return }
    let pista: MediaStream
    try { pista = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch { setAviso('No se pudo abrir el micrófono. Revise el permiso del navegador.'); return }
    const suelta = () => pista.getTracks().forEach((x) => x.stop())
    if (!vivo.current) { suelta(); return }
    const mime = chooseVoiceRecordingMimeType((x) => MediaRecorder.isTypeSupported(x))
    const g = new MediaRecorder(pista, mime ? { mimeType: mime } : undefined)
    const partes: Blob[] = []
    let peso = 0
    g.ondataavailable = (e) => { partes.push(e.data); peso += e.data.size; if (peso > 16 * 1024 * 1024 && g.state === 'recording') g.stop() }
    g.onerror = () => { suelta(); grabadora.current = null; if (vivo.current) { setGrabando(0); setAviso('No se pudo grabar la nota de voz.') } }
    g.onstop = () => {
      suelta()
      grabadora.current = null
      if (!vivo.current) return
      setGrabando(0)
      const tipo = g.mimeType || mime || 'audio/webm'
      void escogeArchivo(new File(partes, `nota-de-voz.${voiceRecordingExtension(tipo)}`, { type: tipo }))
    }
    grabadora.current = g
    setAviso('')
    g.start(1_000)
    setGrabando(1)
  }
  const quien = vista?.cliente.nombre || nombre || telefonoCorto(telefono)
  const conversacion = vista?.conversation?.id
  const atencion = vista?.attention?.needsAttention && conversacion && !yaAtendido(conversacion, vista.attention.since) ? vista.attention : null
  const cerrada = vista?.window && !vista.window.open
  const atendido = () => atender.haz(async () => {
    if (!conversacion) return
    const cual = { conversationId: conversacion, citaId }
    await marcarChatInboxAtendido(cual)
    recuerdaAtendido(conversacion, true)
    void carga(); refresh(); refreshAppointments(); refresca('chats'); refresca('atencion')
    avisa('Marcado como atendido', { accion: 'Deshacer', hacer: () => { void deshacerChatInboxAtendido(cual).then(() => { recuerdaAtendido(conversacion, false); void carga(); refresh(); refresca('chats'); refresca('atencion') }).catch(() => avisa('No se pudo deshacer', { mal: true })) } })
  }, 'No se pudo marcar como atendido.')
  const cabe = Boolean(borrador.trim() || archivo)
  return (
    <div className="nv-pan">
      <header className="nv-cabeza nv-cab-chat">
        <Regresa />
        {citaId ? <div><Avatar nombre={quien} l={42} /><span className="nv-texto"><b>{quien}</b>{hastaCuando && <small>Abierto hasta las {hora(hastaCuando)}</small>}</span></div> : <>
          <button type="button" aria-label={`Ver perfil de ${quien}`} onClick={() => ir({ s: 'cliente', telefono, nombre: quien })}><Avatar nombre={quien} l={42} /><span className="nv-texto"><b>{quien}</b><small>{telefonoCorto(telefono)}</small></span></button>
          <a className="nv-redondo" href={enlaceTel(telefono)} aria-label={`Llamar a ${quien}`}><Icono n="telefono" /></a>
        </>}
      </header>
      {atencion && (
        <div className="nv-atencion nv-atencion-c"><Icono n="asesor" color="#8f6a1f" /><span>{atencion.label}</span><button type="button" disabled={atender.ocupado} onClick={() => { void atendido() }}>Atendido</button></div>
      )}
      <main ref={caja} onScroll={alMover} className="nv-conv">
        {!vista && !error && !fuera && <Cargando filas={3} />}
        {fuera && <Vacio titulo="Chat cerrado">{fuera}</Vacio>}
        {error && <Falla>{error}</Falla>}
        {vista && !vista.conversation && <Vacio titulo="Sin conversación">Este cliente todavía no escribe al WhatsApp de UMBRA.</Vacio>}
        {hayMas && <button type="button" className="nv-antes" disabled={viejos.ocupado} onClick={() => { void verAntes() }}>{viejos.ocupado ? 'Cargando' : 'Ver mensajes anteriores'}</button>}
        {groupChatByDay(mensajes).map((g) => (
          <section key={g.key}>
            {g.key !== 'sin-fecha' && <p className="nv-fechita"><span>{rotuloDia(g.messages[0].at!, ahora)}</span></p>}
            {g.messages.map((m, i) => {
              const junto = (o?: ChatMessage) => Boolean(o) && o!.author === m.author && o!.private === m.private && o!.posRole === m.posRole && Math.abs(Date.parse(o!.at || '0') - Date.parse(m.at || '0')) < 300_000
              return <Globo key={m.id} m={m} referencia={referencia} primero={!junto(g.messages[i - 1])} ultimo={!junto(g.messages[i + 1])} />
            })}
          </section>
        ))}
        {vista?.botPause?.active && <p className="nv-sistema">El asistente está en pausa {windowUntilLabel(vista.botPause.until, ahora)}</p>}
      </main>
      {bajar && <Redondo i="abajo" e="Ir al último mensaje" className="nv-bajar" onClick={alFinal} />}
      {ayuda && <AyudaIA referencia={referencia} texto={borrador} cierra={() => setAyuda(false)} usa={(t) => { setBorrador(t); setAyuda(false); window.requestAnimationFrame(() => campo.current?.focus()) }} />}
      {vista?.conversation && (
        <footer className="nv-redacta">
          <Falla>{envio.error || atender.error || viejos.error || aviso}</Falla>
          {!puede ? <p className="nv-aviso-c">Su acceso permite leer este chat, pero no responder.</p> : cerrada ? <p className="nv-aviso-c">{avisoCerrada(vista.window!.lastIncomingAt)}</p> : (
            <>
              {archivo && url && (
                <div className="nv-previa">
                  {archivo.type.startsWith('image/') ? <img src={url} alt="Vista previa" /> : archivo.type.startsWith('audio/') ? <audio controls src={url} aria-label="Nota de voz" /> : <span>{archivo.name}</span>}
                  <Redondo i="basura" t={18} e="Quitar archivo" onClick={() => setArchivo(null)} />
                </div>
              )}
              {grabando > 0 ? (
                <div className="nv-graba" role="status"><i /><span>Grabando {Math.floor(grabando / 60)}:{String(grabando % 60).padStart(2, '0')}</span><button type="button" onClick={() => { void graba() }}><Icono n="alto" t={16} />Terminar</button></div>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); void envia() }}>
                  <input ref={elegir} type="file" hidden accept={CHAT_UPLOAD_ACCEPT} aria-label="Seleccionar archivo" onChange={(e) => { void escogeArchivo(e.target.files?.[0]); e.currentTarget.value = '' }} />
                  <Redondo i="adjuntar" t={22} e="Adjuntar archivo" disabled={envio.ocupado} onClick={() => elegir.current?.click()} />
                  <div className="nv-escribe">
                    <textarea ref={campo} rows={1} value={borrador} maxLength={4000} placeholder="Mensaje" aria-label="Mensaje" onChange={(e) => setBorrador(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void envia() } }} />
                    <button type="button" className="nv-ia" aria-label="Ayuda para redactar" onClick={() => setAyuda(true)}><Icono n="ia" /></button>
                  </div>
                  {cabe ? <button type="submit" aria-label="Enviar" disabled={envio.ocupado} className="nv-redondo nv-redondo-negro">{envio.ocupado ? <span className="nv-giro" /> : <Icono n="enviar" t={22} />}</button>
                    : <Redondo i="microfono" t={22} e="Grabar nota de voz" onClick={() => { void graba() }} />}
                </form>
              )}
            </>
          )}
        </footer>
      )}
    </div>
  )
}
const avisoCerrada = (ultimo: string | null) => `WhatsApp solo permite responder durante las 24 horas siguientes al último mensaje del cliente${ultimo ? `, que fue el ${larga(getMexicoDateKey(ultimo)).toLowerCase()} a las ${hora(ultimo)}` : ''}. Podrá responder cuando vuelva a escribir.`
const Regresa: React.FC = () => { const { atras } = useNav(); return <Redondo i="atras" e="Regresar" onClick={atras} /> }
