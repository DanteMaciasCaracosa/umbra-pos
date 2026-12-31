// Diseño nuevo del administrador. Usa los mismos datos y permisos que el de siempre; solo cambia la pantalla.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { useBotFallos } from '../context/BotFallosContext'
import { buscarConversacion, leerEnlaceChat } from '../utils/enlaceChat'
import { leerBandeja, precargarBandeja } from '../utils/chatInbox'
import { usePendientes } from './atencion'
import { Activa, Boton, Img, NavContexto, Pregunta, type Listo, type Navegacion, type Pestana, type Ruta, useNav } from './base'
import { Agenda, Cita, Citas, Inicio, Logo } from './citas'
import { Chat, Chats } from './chats'
import { Dashboard, Registros } from './dinero'
import { Asistente, Barberos, FallaBot } from './equipo'
import { Icono } from './iconos'
import { Cliente, Clientes, Espera } from './personas'
import { Gasto, Gastos, Productos, Ticket } from './venta'
import './nuevo.css'

const PESTANAS: Array<[Pestana, string, string]> = [['inicio', 'Inicio', 'inicio'], ['agenda', 'Agenda', 'agenda'], ['productos', 'Productos', 'productos'], ['gastos', 'Gastos', 'gastos'], ['menu', 'Menú', 'menu']]

const Pantalla: React.FC<{ ruta: Ruta }> = ({ ruta: r }) => {
  switch (r.s) {
    case 'cita': return <Cita id={r.id} previa={r.previa} />
    case 'ticket': return <Ticket fecha={r.fecha} cita={r.cita} ticket={r.ticket} />
    case 'citas': return <Citas fecha={r.fecha} />
    case 'chats': return <Chats />
    case 'chat': return <Chat telefono={r.telefono} nombre={r.nombre} />
    case 'espera': return <Espera />
    case 'registros': return <Registros a={r.a} b={r.b} />
    case 'dashboard': return <Dashboard />
    case 'clientes': return <Clientes />
    case 'cliente': return <Cliente telefono={r.telefono} nombre={r.nombre} />
    case 'barberos': return <Barberos />
    case 'asistente': return <Asistente />
    case 'falla': return <FallaBot id={r.id} />
    case 'gasto': return <Gasto fecha={r.fecha} gasto={r.gasto} />
  }
}

const Menu: React.FC<{ alAnterior: () => void }> = ({ alAnterior }) => {
  const { ir } = useNav()
  const count = usePendientes()
  const { enabled, attention } = useBotFallos()
  const [pregunta, setPregunta] = useState(false)
  const sinLeer = leerBandeja()?.items.filter((x) => x.unread).length || 0
  const fichas: Array<[string, string, Ruta, string?]> = [
    ['Chats', 'chats', { s: 'chats' }, count ? `${count} ${count === 1 ? 'pide atención' : 'piden atención'}` : sinLeer ? `${sinLeer} sin leer` : ''],
    ['Clientes', 'clientes', { s: 'clientes' }], ['Lista de espera', 'espera', { s: 'espera' }], ['Citas', 'agenda', { s: 'citas' }],
    ['Registros', 'registros', { s: 'registros' }], ['Dashboard', 'dashboard', { s: 'dashboard' }], ['Barberos', 'barberos', { s: 'barberos' }],
    ...(enabled ? [['Asistente', 'asistente', { s: 'asistente' }, attention ? 'Por revisar' : ''] as [string, string, Ruta, string]] : []),
  ]
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Menú</h1></header>
      <main className="nv-con-nav">
        <div className="nv-fichas">{fichas.map(([t, i, r, b]) => <button key={t} type="button" className="nv-ficha nv-ficha-g" onClick={() => ir(r)}><Img n={i} l={56} /><span className="nv-texto"><b>{t}</b>{b && <small>{b}</small>}</span></button>)}</div>
        <Boton tipo="texto" className="nv-sep" onClick={() => setPregunta(true)}><Icono n="regresar" t={18} />Volver al diseño anterior</Boton>
      </main>
      {pregunta && <Pregunta titulo="¿Volver al diseño anterior?" sub="Sus datos no cambian. Podrá regresar al diseño nuevo desde el botón de arriba." si="Volver al diseño anterior" cierra={() => setPregunta(false)} hacer={async () => { window.setTimeout(alAnterior, 0) }} />}
    </div>
  )
}

const usePC = () => {
  const [pc, setPc] = useState(() => window.matchMedia('(min-width: 1080px)').matches)
  useEffect(() => { const m = window.matchMedia('(min-width: 1080px)'); const f = () => setPc(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  return pc
}

interface Aviso { texto: string; mal?: boolean; accion?: string; hacer?: () => void; id: number }
export const AppNueva: React.FC<{ alAnterior: () => void }> = ({ alAnterior }) => {
  const { syncError, retrySync } = usePos()
  const { enabled: hayChat } = useChatAttention()
  const count = usePendientes()
  const pc = usePC()
  const [enlace] = useState(() => (hayChat ? leerEnlaceChat(window.location.search) : null))
  const [pestana, setPestana] = useState<Pestana>(enlace ? 'menu' : 'inicio')
  const [pila, setPila] = useState<Array<{ r: Ruta; k: number }>>(() => (enlace ? [{ r: { s: 'chats' }, k: 0 }] : []))
  const [listo, setListo] = useState<Listo | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [venta, setVenta] = useState(0)
  const [raiz, setRaiz] = useState<HTMLElement | null>(null)
  const hojas = useRef<Array<() => void>>([])
  const serie = useRef(1)
  const largo = useRef(pila.length)
  const reloj = useRef(0)

  // La pila de pantallas se refleja en el historial: el botón o gesto de regresar del teléfono regresa una pantalla, no sale del POS.
  const hondo = useRef(0)
  const ajusta = useCallback((meta: number) => {
    largo.current = meta
    if (hondo.current < meta) while (hondo.current < meta) { hondo.current += 1; window.history.pushState({ umbra: hondo.current }, '') } else if (hondo.current > meta) {
      const n = hondo.current - meta
      hondo.current = meta
      window.history.go(-n)
    }
  }, [])
  useEffect(() => {
    const limpia = new URLSearchParams(window.location.search)
    if (limpia.has('chat') || limpia.has('diseno')) window.history.replaceState(null, '', window.location.pathname)
    ajusta(largo.current)
    const alVolver = (e: PopStateEvent) => {
      const n = Number((e.state as { umbra?: number } | null)?.umbra || 0)
      if (n >= largo.current) { hondo.current = Math.max(hondo.current, n === largo.current ? n : 0); return }
      const hoja = hojas.current[hojas.current.length - 1]
      if (hoja) { hondo.current = n; hoja(); ajusta(largo.current); return }
      hondo.current = n
      largo.current = n
      setPila((p) => p.slice(0, n))
    }
    window.addEventListener('popstate', alVolver)
    return () => { window.removeEventListener('popstate', alVolver); if (hondo.current) { const n = hondo.current; hondo.current = 0; window.history.go(-n) } }
  }, [ajusta])

  const ir = useCallback((r: Ruta) => { setPila((p) => [...p, { r, k: serie.current++ }]); ajusta(largo.current + 1) }, [ajusta])
  const atras = useCallback(() => { setPila((p) => p.slice(0, -1)); ajusta(Math.max(0, largo.current - 1)) }, [ajusta])
  const aPestana = useCallback((x: Pestana) => { setPestana(x); setPila([]); setListo(null); ajusta(0) }, [ajusta])
  const avisa = useCallback<Navegacion['avisa']>((texto, extra = {}) => {
    window.clearTimeout(reloj.current)
    setAviso({ texto, ...extra, id: Date.now() })
    reloj.current = window.setTimeout(() => setAviso(null), extra.accion ? 6_000 : 2_800)
  }, [])
  const registraHoja = useCallback((cerrar: () => void) => { hojas.current.push(cerrar); return () => { hojas.current = hojas.current.filter((x) => x !== cerrar) } }, [])
  useEffect(() => () => window.clearTimeout(reloj.current), [])
  useEffect(() => { if (hayChat) void precargarBandeja() }, [hayChat])
  useEffect(() => {
    if (!enlace) return
    let vigente = true
    buscarConversacion(enlace)
      .then((x) => { if (!vigente) return; if (x?.telefono) ir({ s: 'chat', telefono: x.telefono, nombre: x.nombre }); else avisa('Ese chat ya no está entre los recientes', { mal: true }) })
      .catch(() => { if (vigente) avisa('No se pudo abrir el chat del correo', { mal: true }) })
    return () => { vigente = false }
  }, [enlace, ir, avisa])
  // La barra del teléfono toma el color de la pantalla.
  useEffect(() => {
    const m = document.querySelector('meta[name="theme-color"]')
    const previo = m?.getAttribute('content') || ''
    m?.setAttribute('content', '#ffffff')
    return () => { m?.setAttribute('content', previo) }
  }, [])

  // Con el teclado abierto la app ocupa solo lo que queda a la vista: el campo y los botones nunca quedan tapados.
  const todo = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const v = window.visualViewport
    const e = todo.current
    if (!v || !e) return
    const ajusta = () => {
      const teclado = v.scale <= 1.01 && window.innerHeight - v.height > 120
      e.style.height = teclado ? `${v.height}px` : ''
      e.style.top = teclado ? `${v.offsetTop}px` : ''
      e.style.bottom = teclado ? 'auto' : ''
      e.classList.toggle('nv-teclado', teclado)
    }
    v.addEventListener('resize', ajusta)
    v.addEventListener('scroll', ajusta)
    return () => { v.removeEventListener('resize', ajusta); v.removeEventListener('scroll', ajusta) }
  }, [])

  const nav = useMemo<Navegacion>(() => ({ pc, pestana, ir, atras, aPestana, listo: setListo, avisa, registraHoja, raizHojas: raiz }), [pc, pestana, ir, atras, aPestana, avisa, registraHoja, raiz])
  const vista = pc && pestana === 'inicio' ? 'agenda' : pestana
  const Barra = (
    <nav aria-label="Principal" className="nv-nav">
      {PESTANAS.filter(([p]) => !pc || p !== 'inicio').map(([p, t, i]) => (
        <button key={p} type="button" aria-current={vista === p ? 'page' : undefined} onClick={() => aPestana(p)}><Img n={i} l={32} />{t}{p === 'menu' && count > 0 && <i aria-label="Hay chats que piden atención" />}</button>
      ))}
    </nav>
  )
  const Principal = (
    <>
      {vista === 'inicio' && <Inicio />}
      {vista === 'agenda' && <Agenda />}
      {vista === 'productos' && <Productos cantidad={venta} pon={setVenta} />}
      {vista === 'gastos' && <Gastos />}
      {vista === 'menu' && <Menu alAnterior={alAnterior} />}
    </>
  )
  const Pila = pila.map(({ r, k }, i) => {
    const encima = i === pila.length - 1
    return <Activa.Provider key={k} value={encima}><div className={`nv-capa ${encima ? '' : 'nv-tapada'}`} {...(encima ? {} : { inert: '' })}><Pantalla ruta={r} /></div></Activa.Provider>
  })
  const tapa = pila.length > 0
  return (
    <NavContexto.Provider value={nav}>
      <div ref={todo} className={`nv ${pc ? 'nv-pc' : ''}`}>
        {syncError && <div role="alert" className="nv-sinred"><span>{syncError}</span><button type="button" onClick={retrySync}>Reintentar</button></div>}
        {pc ? (
          <>
            <header className="nv-arriba"><Logo />{Barra}</header>
            <div className="nv-tres-c">
              <div className="nv-caja"><Inicio /></div>
              <div className="nv-caja">{Principal}</div>
              <div className="nv-caja">{tapa ? Pila : <p className="nv-nada">Seleccione una cita para ver su detalle</p>}</div>
            </div>
          </>
        ) : (
          <div className="nv-uno">
            <Activa.Provider value={!tapa}><div className={`nv-base ${tapa ? 'nv-tapada' : ''}`} {...(tapa ? { inert: '' } : {})}>{Principal}<div className="nv-nav-f">{Barra}</div></div></Activa.Provider>
            {Pila}
          </div>
        )}
        {listo && (
          <div className="nv-listo" role="status">
            <div>
              <svg width="104" height="104" viewBox="0 0 112 112" fill="none" stroke="#15803d" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="56" cy="56" r="52" style={{ '--l': 327 } as React.CSSProperties} /><path d="M36 57l14 14 27-29" style={{ '--l': 62, animationDelay: '.35s' } as React.CSSProperties} /></svg>
              <h2>{listo.titulo}</h2><p>{listo.detalle}</p><b>{listo.monto}</b>
            </div>
            <footer className="nv-pie"><Boton autoFocus onClick={() => setListo(null)}>Continuar</Boton></footer>
          </div>
        )}
        {aviso && <div key={aviso.id} role="status" className="nv-aviso"><span className={aviso.mal ? 'nv-mal' : ''}><Icono n={aviso.mal ? 'aviso' : 'listo'} t={18} color={aviso.mal ? '#ffb4b4' : '#4ade80'} />{aviso.texto}{aviso.accion && <button type="button" onClick={() => { setAviso(null); aviso.hacer?.() }}>{aviso.accion}</button>}</span></div>}
        <div ref={setRaiz} />
      </div>
    </NavContexto.Provider>
  )
}
export default AppNueva
