// Diseño nuevo del administrador. Usa los mismos datos y permisos que el de siempre; solo cambia la pantalla.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { buscarConversacion, leerEnlaceChat } from '../utils/enlaceChat'
import { leerBandeja, precargarBandeja } from '../utils/chatInbox'
import { useBarraBlanca } from './Acceso'
import { usePendientes } from './atencion'
import { Activa, Boton, Img, Lugar, NavContexto, Pregunta, type Listo, type Navegacion, type Pestana, type Ruta, useNav } from './base'
import { Cita, Citas, CitasDeHoy, Inicio } from './citas'
import { Chat, Chats } from './chats'
import { Caja, Dashboard, Registros } from './dinero'
import { Barbero, Barberos, Limpieza } from './equipo'
import { Icono } from './iconos'
import { Cliente, Clientes, Espera } from './personas'
import { Gasto, Gastos, Productos, Ticket } from './venta'
import './nuevo.css'
import './pantallas.css'

const PESTANAS: Array<[Pestana, string, string]> = [['inicio', 'Inicio', 'inicio'], ['productos', 'Productos', 'productos'], ['caja', 'Caja', 'caja'], ['gastos', 'Gastos', 'gastos'], ['menu', 'Menú', 'menu']]
type Seccion = 'chats' | 'clientes' | 'citas' | 'espera' | 'registros' | 'dashboard' | 'barberos' | 'limpieza'
const SECCIONES: Record<Seccion, [string, string]> = {
  chats: ['Chats', 'chats'], clientes: ['Clientes', 'clientes'], citas: ['Citas', 'agenda'], espera: ['Lista de espera', 'espera'],
  registros: ['Registros', 'registros'], dashboard: ['Dashboard', 'dashboard'], barberos: ['Barberos', 'barberos'], limpieza: ['Limpieza', 'limpieza'],
}
const esSeccion = (r: Ruta): r is Extract<Ruta, { s: Seccion }> => r.s in SECCIONES
// En computadora todo queda a la vista en la columna de la izquierda.
const LADO: Array<Array<Pestana | Seccion>> = [['inicio', 'caja', 'citas', 'registros', 'productos', 'gastos'], ['chats', 'clientes', 'espera'], ['barberos', 'limpieza', 'dashboard']]

const Pantalla: React.FC<{ ruta: Ruta }> = ({ ruta: r }) => {
  switch (r.s) {
    case 'cita': return <Cita id={r.id} previa={r.previa} />
    case 'ticket': return <Ticket fecha={r.fecha} cita={r.cita} ticket={r.ticket} />
    case 'citas': return <Citas fecha={r.fecha} />
    case 'chats': return <Chats />
    case 'chat': return <Chat telefono={r.telefono} nombre={r.nombre} />
    case 'espera': return <Espera />
    case 'registros': return <Registros fecha={r.fecha} />
    case 'dashboard': return <Dashboard />
    case 'clientes': return <Clientes />
    case 'cliente': return <Cliente telefono={r.telefono} nombre={r.nombre} />
    case 'barberos': return <Barberos />
    case 'barbero': return <Barbero id={r.id} />
    case 'limpieza': return <Limpieza />
    case 'gasto': return <Gasto fecha={r.fecha} gasto={r.gasto} />
  }
}

const useAvisoChats = () => {
  const count = usePendientes()
  const sinLeer = leerBandeja()?.items.filter((x) => x.unread).length || 0
  return { count, texto: count ? `${count} ${count === 1 ? 'pide atención' : 'piden atención'}` : sinLeer ? `${sinLeer} sin leer` : '' }
}
const Volver: React.FC<{ alAnterior: () => void }> = ({ alAnterior }) => {
  const [pregunta, setPregunta] = useState(false)
  return (
    <>
      <Boton tipo="texto" className="nv-volver" onClick={() => setPregunta(true)}><Icono n="regresar" t={18} />Volver al diseño anterior</Boton>
      {pregunta && <Pregunta titulo="¿Volver al diseño anterior?" sub="Sus datos no cambian. Podrá regresar al diseño nuevo desde el botón de arriba." si="Volver al diseño anterior" cierra={() => setPregunta(false)} hacer={async () => { window.setTimeout(alAnterior, 0) }} />}
    </>
  )
}
const Menu: React.FC<{ alAnterior: () => void }> = ({ alAnterior }) => {
  const { ir } = useNav()
  const { texto } = useAvisoChats()
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Menú</h1></header>
      <main className="nv-con-nav">
        <div className="nv-fichas">{(Object.keys(SECCIONES) as Seccion[]).map((x) => <button key={x} type="button" className="nv-ficha nv-ficha-g" onClick={() => ir({ s: x })}><Img n={SECCIONES[x][1]} l={50} /><span className="nv-texto"><b>{SECCIONES[x][0]}</b>{x === 'chats' && texto && <small>{texto}</small>}</span></button>)}</div>
        <Volver alAnterior={alAnterior} />
      </main>
    </div>
  )
}

const usePC = () => {
  const [pc, setPc] = useState(() => window.matchMedia('(min-width: 1080px)').matches)
  useEffect(() => { const m = window.matchMedia('(min-width: 1080px)'); const f = () => setPc(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  return pc
}

const Lado: React.FC<{ actual: Pestana | Seccion; aPestana: (x: Pestana) => void; aSeccion: (x: Seccion) => void; alAnterior: () => void }> = ({ actual, aPestana, aSeccion, alAnterior }) => {
  const { count } = useAvisoChats()
  return (
    <aside className="nv-lado">
      <Img n="umbra" l={112} clase="nv-lado-m" />
      <nav aria-label="Principal">
        {LADO.map((grupo) => (
          <div key={grupo[0]}>
            {grupo.map((x) => {
              const de = PESTANAS.find(([p]) => p === x)
              const [t, i] = de ? [de[1], de[2]] : SECCIONES[x as Seccion]
              return <button key={x} type="button" aria-current={actual === x ? 'page' : undefined} onClick={() => { if (de) aPestana(de[0]); else aSeccion(x as Seccion) }}><Img n={i} l={30} />{t}{x === 'chats' && count > 0 && <i aria-label="Hay chats que piden atención">{count}</i>}</button>
            })}
          </div>
        ))}
      </nav>
      <Volver alAnterior={alAnterior} />
    </aside>
  )
}

interface Aviso { texto: string; mal?: boolean; accion?: string; hacer?: () => void; id: number }
export const AppNueva: React.FC<{ alAnterior: () => void }> = ({ alAnterior }) => {
  const { syncError, retrySync } = usePos()
  const { enabled: hayChat } = useChatAttention()
  const count = usePendientes()
  const pc = usePC()
  const [enlace] = useState(() => (hayChat ? leerEnlaceChat(window.location.search) : null))
  const [pestana, setPestana] = useState<Pestana>(enlace && !pc ? 'menu' : 'inicio')
  // En computadora las secciones del menú se abren en grande y lo demás (una cita, un ticket) en el panel de la derecha.
  const [seccion, setSeccion] = useState<{ r: Ruta; k: number } | null>(() => (enlace && pc ? { r: { s: 'chats' }, k: 0 } : null))
  const [pila, setPila] = useState<Array<{ r: Ruta; k: number }>>(() => (enlace && !pc ? [{ r: { s: 'chats' }, k: 0 }] : []))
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

  const abreSeccion = useCallback((r: Ruta | null) => { setSeccion(r && { r, k: serie.current++ }); setPila([]); ajusta(0) }, [ajusta])
  const ir = useCallback((r: Ruta) => {
    if (pc && esSeccion(r)) { abreSeccion(r); return }
    setPila((p) => [...p, { r, k: serie.current++ }])
    ajusta(largo.current + 1)
  }, [ajusta, pc, abreSeccion])
  const atras = useCallback(() => { setPila((p) => p.slice(0, -1)); ajusta(Math.max(0, largo.current - 1)) }, [ajusta])
  const aPestana = useCallback((x: Pestana) => { setPestana(x); setSeccion(null); setPila([]); setListo(null); ajusta(0) }, [ajusta])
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
  useBarraBlanca()
  // Si la ventana se angosta, la sección abierta pasa a ser una pantalla más, como en el celular.
  useEffect(() => {
    if (pc || !seccion) return
    setPila((p) => [seccion, ...p])
    setSeccion(null)
    ajusta(largo.current + 1)
  }, [pc, seccion, ajusta])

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
  const vista = pc && pestana === 'menu' ? 'inicio' : pestana
  // Desde el centro, lo que se toca reemplaza lo que había en el panel; desde el panel se apila y se puede regresar.
  const navCentro = useMemo<Navegacion>(() => ({ ...nav, ir: (r) => { if (esSeccion(r)) { abreSeccion(r); return } setPila([{ r, k: serie.current++ }]); ajusta(1) } }), [nav, abreSeccion, ajusta])
  const Barra = (
    <nav aria-label="Principal" className="nv-nav">
      {PESTANAS.map(([p, t, i]) => (
        <button key={p} type="button" aria-current={vista === p ? 'page' : undefined} onClick={() => aPestana(p)} className={p === 'caja' ? 'nv-nav-c' : ''}><Img n={i} l={p === 'caja' ? 46 : 32} />{t}{p === 'menu' && count > 0 && <i aria-label="Hay chats que piden atención" />}</button>
      ))}
    </nav>
  )
  const Principal = (
    <>
      {vista === 'inicio' && <Inicio />}
      {vista === 'productos' && <Productos cantidad={venta} pon={setVenta} />}
      {vista === 'caja' && <Caja />}
      {vista === 'gastos' && <Gastos />}
      {vista === 'menu' && <Menu alAnterior={alAnterior} />}
    </>
  )
  const Pila = pila.map(({ r, k }, i) => {
    const encima = i === pila.length - 1
    return <Activa.Provider key={k} value={encima}><Lugar.Provider value={pc && !i ? 'panel' : 'capa'}><div className={`nv-capa ${encima ? '' : 'nv-tapada'}`} {...(encima ? {} : { inert: '' })}><Pantalla ruta={r} /></div></Lugar.Provider></Activa.Provider>
  })
  const tapa = pila.length > 0
  return (
    <NavContexto.Provider value={nav}>
      <div ref={todo} className={`nv ${pc ? 'nv-pc' : ''}`}>
        {syncError && <div role="alert" className="nv-sinred"><span>{syncError}</span><button type="button" onClick={retrySync}>Reintentar</button></div>}
        {pc ? (
          <div className={`nv-pc-c ${tapa ? 'nv-con-panel' : ''} ${seccion?.r.s === 'chats' ? 'nv-pc-chats' : ''}`}>
            <Lado actual={seccion ? (seccion.r.s as Seccion) : vista} aPestana={aPestana} aSeccion={(x) => abreSeccion({ s: x })} alAnterior={alAnterior} />
            <NavContexto.Provider value={navCentro}><div className="nv-medio">
              {seccion ? <Lugar.Provider key={seccion.k} value="seccion"><Pantalla ruta={seccion.r} /></Lugar.Provider>
                : vista === 'inicio' ? <div className="nv-doble"><div className="nv-caja"><Inicio /></div><div className="nv-caja"><CitasDeHoy /></div></div> : Principal}
            </div></NavContexto.Provider>
            {(tapa || seccion?.r.s === 'chats') && <div className="nv-panel-d">{tapa ? Pila : <p className="nv-nada">Seleccione un chat</p>}</div>}
          </div>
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
