// Diseño nuevo, para el administrador y el gerente. Cada quien ve y hace lo mismo que antes; solo cambia la pantalla.
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { buscarConversacion, leerEnlaceChat } from '../utils/enlaceChat'
import { clearAdminPin, esAdmin, getHorarioGerente } from '../utils/adminAuth'
import { horaDoce } from '../utils/fechas'
import { precargarBandeja } from '../utils/chatInbox'
import { useBarra } from './Acceso'
import { Piden, usePiden } from './atencion'
import { Activa, Boton, Img, Logo, Lugar, NavContexto, type Listo, type Navegacion, type Pestana, type Ruta, Pregunta, useNav } from './base'
import { Cita, Citas, Inicio } from './citas'
import { Chat, Chats } from './chats'
import { Caja, Dashboard, Registros } from './dinero'
import { Barbero, Barberos, Limpieza, Retardos } from './equipo'
import { RegistrosGerente } from './gerente'
import { Icono } from './iconos'
import { Espera } from './espera'
import { Cliente, Clientes } from './personas'
import { Gasto, Gastos, Ticket } from './venta'
import { ApartadoInventario, Inventario, useFallas, usePorAcabarse } from './inventario'
import './nuevo.css'
import './pantallas.css'

const PESTANAS: Array<[Pestana, string, string]> = [['inicio', 'Inicio', 'inicio'], ['inventario', 'Inventario', 'inventario'], ['caja', 'Caja', 'caja'], ['gastos', 'Gastos', 'gastos'], ['menu', 'Menú', 'menu']]
type Seccion = 'chats' | 'clientes' | 'citas' | 'espera' | 'registros' | 'dashboard' | 'barberos' | 'retardos' | 'limpieza'
const SECCIONES: Record<Seccion, [string, string]> = {
  chats: ['Chats', 'chats'], clientes: ['Clientes', 'clientes'], citas: ['Citas', 'agenda'], espera: ['Lista de espera', 'espera'],
  registros: ['Registros', 'registros'], dashboard: ['Dashboard', 'dashboard'], barberos: ['Barberos', 'barberos'], retardos: ['Retardos', 'retardos'], limpieza: ['Limpieza', 'limpieza'],
}
// El gerente no tiene gastos, clientes, dashboard ni el equipo; sí registros a la mano.
const PESTANAS_GERENTE: typeof PESTANAS = [['inicio', 'Inicio', 'inicio'], ['inventario', 'Inventario', 'inventario'], ['caja', 'Caja', 'caja'], ['registros', 'Registros', 'registros'], ['menu', 'Menú', 'menu']]
const MENU_GERENTE: Seccion[] = ['chats', 'citas', 'espera', 'retardos', 'limpieza']
const LADO_GERENTE: Array<Array<Pestana | Seccion>> = [['inicio', 'caja', 'citas', 'registros', 'inventario'], ['chats', 'espera'], ['retardos', 'limpieza']]
const pestanas = () => (esAdmin() ? PESTANAS : PESTANAS_GERENTE)
const esSeccion = (r: Ruta): r is Extract<Ruta, { s: Seccion }> => r.s in SECCIONES
// En computadora todo queda a la vista en la columna de la izquierda.
const LADO: Array<Array<Pestana | Seccion>> = [['inicio', 'caja', 'citas', 'registros', 'inventario', 'gastos'], ['chats', 'clientes', 'espera'], ['barberos', 'retardos', 'limpieza', 'dashboard']]

const Pantalla: React.FC<{ ruta: Ruta }> = ({ ruta: r }) => {
  switch (r.s) {
    case 'cita': return <Cita id={r.id} previa={r.previa} />
    case 'ticket': return <Ticket fecha={r.fecha} cita={r.cita} ticket={r.ticket} motivo={r.motivo} />
    case 'citas': return <Citas fecha={r.fecha} />
    case 'chats': return <Chats />
    case 'chat': return <Chat telefono={r.telefono} nombre={r.nombre} citaId={r.citaId} />
    case 'espera': return <Espera />
    case 'apartado': return <ApartadoInventario id={r.id} />
    case 'registros': return esAdmin() ? <Registros fecha={r.fecha} /> : <RegistrosGerente fecha={r.fecha} />
    case 'dashboard': return esAdmin() ? <Dashboard /> : null
    case 'clientes': return esAdmin() ? <Clientes /> : null
    case 'cliente': return esAdmin() ? <Cliente telefono={r.telefono} nombre={r.nombre} /> : null
    case 'barberos': return esAdmin() ? <Barberos /> : null
    case 'barbero': return esAdmin() ? <Barbero id={r.id} /> : null
    case 'retardos': return <Retardos />
    case 'limpieza': return <Limpieza />
    case 'gasto': return esAdmin() ? <Gasto fecha={r.fecha} gasto={r.gasto} /> : null
  }
}

const pideTexto = (n: number) => `${n} ${n === 1 ? 'pide atención' : 'piden atención'}`
/** Pregunta antes de salir: para volver a entrar hace falta el PIN. */
const Salir: React.FC<{ cierra: () => void }> = ({ cierra }) => {
  const { setIsAuthenticated } = usePos()
  return <Pregunta titulo="¿Cerrar sesión?" sub="Para volver a entrar se pide el PIN." si="Cerrar sesión" hacer={async () => { clearAdminPin(); setIsAuthenticated(false) }} cierra={cierra} />
}
const Menu: React.FC = () => {
  const { ir } = useNav()
  const n = useContext(Piden).length
  const [sale, setSale] = useState(false)
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Menú</h1><Logo /></header>
      <main className="nv-con-nav">
        <div className="nv-fichas">{(esAdmin() ? Object.keys(SECCIONES) as Seccion[] : MENU_GERENTE).map((x) => <button key={x} type="button" className="nv-ficha nv-ficha-g" onClick={() => ir({ s: x })}>{x === 'chats' && n > 0 && <i className="nv-punto" aria-hidden="true" />}<Img n={SECCIONES[x][1]} l={54} /><b>{SECCIONES[x][0]}</b>{x === 'chats' && n > 0 && <small>{pideTexto(n)}</small>}</button>)}</div>
        <Boton tipo="gris" className="nv-salir" onClick={() => setSale(true)}><Icono n="salir" t={20} />Cerrar sesión</Boton>
      </main>
      {sale && <Salir cierra={() => setSale(false)} />}
    </div>
  )
}

const usePC = () => {
  const [pc, setPc] = useState(() => window.matchMedia('(min-width: 1080px)').matches)
  useEffect(() => { const m = window.matchMedia('(min-width: 1080px)'); const f = () => setPc(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  return pc
}

const Lado: React.FC<{ actual: Pestana | Seccion; aPestana: (x: Pestana) => void; aSeccion: (x: Seccion) => void }> = ({ actual, aPestana, aSeccion }) => {
  const count = useContext(Piden).length
  const [sale, setSale] = useState(false)
  const porAcabarse = usePorAcabarse()
  const fallas = (useFallas(esAdmin()).datos || []).filter((x) => !x.resuelta).length
  return (
    <aside className="nv-lado">
      <Logo />
      <nav aria-label="Principal">
        {(esAdmin() ? LADO : LADO_GERENTE).map((grupo) => (
          <div key={grupo[0]}>
            {grupo.map((x) => {
              const de = pestanas().find(([p]) => p === x)
              const [t, i] = de ? [de[1], de[2]] : SECCIONES[x as Seccion]
              return <button key={x} type="button" aria-current={actual === x ? 'page' : undefined} onClick={() => { if (de) aPestana(de[0]); else aSeccion(x as Seccion) }}><Img n={i} l={30} />{t}{x === 'chats' && count > 0 && <i aria-label="Hay chats que piden atención">{count}</i>}{x === 'inventario' && porAcabarse + fallas > 0 && <i aria-label={porAcabarse > 0 ? 'Hay productos por acabarse' : 'Hay fallas pendientes'}>{porAcabarse + fallas}</i>}</button>
            })}
          </div>
        ))}
      </nav>
      <button type="button" className="nv-lado-s" onClick={() => setSale(true)}><Icono n="salir" t={20} />Cerrar sesión</button>
      {sale && <Salir cierra={() => setSale(false)} />}
    </aside>
  )
}

interface Aviso { texto: string; mal?: boolean; accion?: string; hacer?: () => void; id: number }
export const AppNueva: React.FC<{ avisoCierre?: boolean }> = ({ avisoCierre }) => {
  const { syncError, retrySync } = usePos()
  const admin = esAdmin()
  const { enabled: hayChat } = useChatAttention()
  const piden = usePiden(hayChat)
  const count = piden.length
  const pc = usePC()
  const [enlace] = useState(() => (hayChat ? leerEnlaceChat(window.location.search) : null))
  const [pestana, setPestana] = useState<Pestana>(enlace && !pc ? 'menu' : 'inicio')
  // En computadora las secciones del menú se abren en grande y lo demás (una cita, un ticket) en el panel de la derecha.
  const [seccion, setSeccion] = useState<{ r: Ruta; k: number } | null>(() => (enlace && pc ? { r: { s: 'chats' }, k: 0 } : null))
  const [pila, setPila] = useState<Array<{ r: Ruta; k: number }>>(() => (enlace && !pc ? [{ r: { s: 'chats' }, k: 0 }] : []))
  const [listo, setListo] = useState<Listo | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  // El administrador ve en la barra que hay herramientas por atender.
  const pendientes = (useFallas(admin).datos || []).filter((x) => !x.resuelta).length
  const porAcabarse = usePorAcabarse()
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
    if (limpia.has('chat')) window.history.replaceState(null, '', window.location.pathname)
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
  // Tocar «Inicio» estando en inicio regresa la lista hasta arriba.
  const [vuelta, setVuelta] = useState(0)
  const aPestana = useCallback((x: Pestana) => { setPestana(x); if (x === 'inicio') setVuelta((n) => n + 1); setSeccion(null); setPila([]); setListo(null); ajusta(0) }, [ajusta])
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
      .then((x) => { if (!vigente) return; if (admin ? x?.telefono : x?.citaId) ir({ s: 'chat', telefono: x!.telefono || '', nombre: x!.nombre, ...(admin ? {} : { citaId: x!.citaId }) }); else avisa('Ese chat ya no está entre los recientes', { mal: true }) })
      .catch(() => { if (vigente) avisa('No se pudo abrir el chat del correo', { mal: true }) })
    return () => { vigente = false }
  }, [enlace, ir, avisa, admin])
  useBarra('#ffffff')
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
      {pestanas().map(([p, t, i]) => (
        <button key={p} type="button" aria-current={vista === p ? 'page' : undefined} onClick={() => aPestana(p)} className={p === 'caja' ? 'nv-nav-c' : ''}><Img n={i} l={p === 'caja' ? 36 : 32} />{t}{p === 'menu' && count > 0 && <i aria-label="Hay chats que piden atención" />}{p === 'inventario' && (porAcabarse > 0 || pendientes > 0) && <i aria-label={porAcabarse > 0 ? 'Hay productos por acabarse' : 'Hay fallas pendientes'} />}</button>
      ))}
    </nav>
  )
  const Principal = (
    <>
      {vista === 'inicio' && <Inicio key={vuelta} />}
      {vista === 'inventario' && <Inventario />}
      {vista === 'caja' && <Caja />}
      {vista === 'gastos' && admin && <Gastos />}
      {vista === 'registros' && !admin && <RegistrosGerente enBarra />}
      {vista === 'menu' && <Menu />}
    </>
  )
  const Pila = pila.map(({ r, k }, i) => {
    const encima = i === pila.length - 1
    return <Activa.Provider key={k} value={encima}><Lugar.Provider value={pc && !i ? 'panel' : 'capa'}><div className={`nv-capa ${encima ? '' : 'nv-tapada'}`} {...(encima ? {} : { inert: '' })}><Pantalla ruta={r} /></div></Lugar.Provider></Activa.Provider>
  })
  const tapa = pila.length > 0
  return (
    <NavContexto.Provider value={nav}>
      <Piden.Provider value={piden}>
      <div ref={todo} className={`nv ${pc ? 'nv-pc' : ''}`}>
        {syncError && <div role="alert" className="nv-sinred"><span>{syncError}</span><button type="button" onClick={retrySync}>Reintentar</button></div>}
        {avisoCierre && !syncError && !admin && <p role="status" className="nv-sinred">Su sesión se cerrará a las {horaDoce(getHorarioGerente()?.cierra || '19:00')}. Guarde los cambios pendientes.</p>}
        {pc ? (
          <div className={`nv-pc-c ${tapa ? 'nv-con-panel' : ''} ${seccion?.r.s === 'chats' ? 'nv-pc-chats' : ''}`}>
            <Lado actual={seccion ? (seccion.r.s as Seccion) : vista} aPestana={aPestana} aSeccion={(x) => abreSeccion({ s: x })} />
            <NavContexto.Provider value={navCentro}><div className="nv-medio">
              {seccion ? <Lugar.Provider key={seccion.k} value="seccion"><Pantalla ruta={seccion.r} /></Lugar.Provider> : Principal}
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
      </Piden.Provider>
    </NavContexto.Provider>
  )
}
export default AppNueva
