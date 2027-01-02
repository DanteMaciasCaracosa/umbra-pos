// Navegación, datos y piezas que comparten todas las pantallas del diseño nuevo.
import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CitaAdmin, Expense, Ticket } from '../types'
import { getCitasPorFecha } from '../utils/adminApi'
import { alCambiarSesion } from '../utils/adminAuth'
import { useActualizacionAutomatica } from '../utils/useActualizacionAutomatica'
import { Icono, type NombreIcono } from './iconos'
import { avanceFases, digitos, enlaceTel, estadoCita, iniciales, telefonoCorto, turnoDelDia, type EstadoCita } from './reglas'
import { usePos } from '../context/PosContext'

// ---------- navegación ----------
export type Pestana = 'inicio' | 'inventario' | 'caja' | 'gastos' | 'registros' | 'menu'
export type Ruta =
  | { s: 'cita'; id: number; previa?: CitaAdmin }
  | { s: 'ticket'; fecha: string; cita?: CitaAdmin; ticket?: Ticket; motivo?: string }
  | { s: 'citas'; fecha?: string }
  | { s: 'chats' } | { s: 'chat'; telefono: string; nombre: string; /** El gerente abre el chat por la cita: nunca recibe el teléfono. */ citaId?: number }
  | { s: 'espera' } | { s: 'apartado'; id: 'trabajo' | 'limpieza' | 'venta' | 'fallas' | 'movimientos' }
  | { s: 'registros'; fecha?: string } | { s: 'dashboard' }
  | { s: 'clientes' } | { s: 'cliente'; telefono: string; nombre: string }
  | { s: 'barberos' } | { s: 'barbero'; id?: string } | { s: 'retardos' } | { s: 'limpieza' }
  | { s: 'gasto'; fecha: string; gasto?: Expense }
export interface Listo { titulo: string; detalle: string; monto: string }
export interface Navegacion {
  pc: boolean
  pestana: Pestana
  ir: (ruta: Ruta) => void
  atras: () => void
  aPestana: (pestana: Pestana) => void
  /** Pantalla completa de confirmación (visita o venta guardada). */
  listo: (x: Listo) => void
  avisa: (texto: string, extra?: { mal?: boolean; accion?: string; hacer?: () => void }) => void
  registraHoja: (cerrar: () => void) => () => void
  raizHojas: HTMLElement | null
}
export const NavContexto = createContext<Navegacion | null>(null)
export const useNav = (): Navegacion => {
  const nav = useContext(NavContexto)
  if (!nav) throw new Error('useNav necesita la app nueva')
  return nav
}
/** Dónde se dibuja una pantalla: encima de otra (celular), como sección completa o en el panel de la derecha (computadora). */
export const Lugar = createContext<'capa' | 'seccion' | 'panel'>('capa')
/** Falso en las pantallas que quedaron debajo de otra: dejan de pedir datos. */
export const Activa = createContext(true)

// ---------- datos ----------
const memoria = new Map<string, unknown>()
const oyentes = new Map<string, Set<() => void>>()
alCambiarSesion(() => memoria.clear())
/** Vuelve a pedir los datos cuya clave empieza así, en cualquier pantalla abierta. */
export const refresca = (prefijo: string) => {
  for (const [clave, grupo] of oyentes) if (clave.startsWith(prefijo)) grupo.forEach((x) => x())
}
export const mensajeDe = (causa: unknown, respaldo: string) => (causa instanceof Error && causa.message ? causa.message : respaldo)

export interface Datos<T> { datos: T | null; error: string; recarga: () => Promise<void>; poner: (x: T) => void }
/** Lo último que se vio aparece al instante y se actualiza por detrás. Sin clave no pide nada. */
export function useDatos<T>(clave: string, pedir: () => Promise<T>, cadaMs = 10_000): Datos<T> {
  const activa = useContext(Activa)
  const [estado, setEstado] = useState<{ clave: string; datos: T | null; error: string }>(() => ({ clave, datos: (memoria.get(clave) as T) ?? null, error: '' }))
  const actual = useRef({ clave, pedir, turno: 0 })
  actual.current.clave = clave
  actual.current.pedir = pedir
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  const recarga = useCallback(async () => {
    const { clave: k } = actual.current
    if (!k) return
    const turno = ++actual.current.turno
    try {
      const datos = await actual.current.pedir()
      if (turno !== actual.current.turno || k !== actual.current.clave) return
      memoria.set(k, datos)
      if (vivo.current) setEstado({ clave: k, datos, error: '' })
    } catch (causa) {
      if (turno === actual.current.turno && k === actual.current.clave && vivo.current) {
        setEstado((e) => ({ clave: k, datos: e.clave === k ? e.datos : (memoria.get(k) as T) ?? null, error: mensajeDe(causa, 'No se pudo cargar la información.') }))
      }
    }
  }, [])
  useEffect(() => {
    if (!activa || !clave) return
    setEstado((e) => (e.clave === clave ? e : { clave, datos: (memoria.get(clave) as T) ?? null, error: '' }))
    void recarga()
  }, [activa, clave, recarga])
  useEffect(() => {
    if (!clave) return
    const grupo = oyentes.get(clave) || new Set<() => void>()
    const oir = () => { void recarga() }
    grupo.add(oir)
    oyentes.set(clave, grupo)
    return () => { grupo.delete(oir); if (!grupo.size) oyentes.delete(clave) }
  }, [clave, recarga])
  useActualizacionAutomatica(async () => { if (activa && clave) await recarga() }, cadaMs)
  const poner = useCallback((x: T) => { memoria.set(actual.current.clave, x); setEstado({ clave: actual.current.clave, datos: x, error: '' }) }, [])
  const vigente = estado.clave === clave ? estado : { datos: (memoria.get(clave) as T) ?? null, error: '' }
  return { datos: vigente.datos, error: vigente.error, recarga, poner }
}
// El servidor manda el folio de la cita como texto; aquí siempre se compara como número.
export const conFolio = <T extends { id: number }>(cita: T): T => ({ ...cita, id: Number(cita.id) })
export const useCitas = (fecha: string) => useDatos(fecha ? `citas:${fecha}` : '', async () => (await getCitasPorFecha(fecha, { limit: 200 })).data.map(conFolio))

export const useAhora = (cadaMs = 15_000) => {
  const [ahora, setAhora] = useState(Date.now)
  useEffect(() => {
    // Avanza junto con el reloj: a las 9:00:00 en punto cambia lo que depende de las 9:00.
    let t = 0
    const poner = () => { window.clearTimeout(t); setAhora(Date.now()); t = window.setTimeout(poner, cadaMs - (Date.now() % cadaMs) + 20) }
    t = window.setTimeout(poner, cadaMs - (Date.now() % cadaMs) + 20)
    document.addEventListener('visibilitychange', poner)
    window.addEventListener('focus', poner)
    window.addEventListener('pageshow', poner)
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', poner); window.removeEventListener('focus', poner); window.removeEventListener('pageshow', poner) }
  }, [cadaMs])
  return ahora
}
/** Evita el doble toque y deja el error a la vista. */
export const useAccion = () => {
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const corre = useRef(false)
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  const haz = useCallback(async (accion: () => Promise<unknown>, respaldo = 'No se pudo guardar. Intente de nuevo.') => {
    if (corre.current) return false
    corre.current = true
    setOcupado(true)
    setError('')
    try { await accion(); return true } catch (causa) { if (vivo.current) setError(mensajeDe(causa, respaldo)); return false } finally {
      corre.current = false
      if (vivo.current) setOcupado(false)
    }
  }, [])
  return { ocupado, error, haz, setError }
}

// ---------- imágenes ----------
const ARCHIVOS = import.meta.glob<string>('./img/*.webp', { eager: true, query: '?url', import: 'default' })
export const imagen = (nombre: string): string => ARCHIVOS[`./img/${nombre}.webp`] || ''
export const Img: React.FC<{ n: string; l: number; clase?: string }> = ({ n, l, clase = '' }) => (
  <img src={imagen(n)} alt="" width={l} height={l} draggable={false} className={`nv-img ${clase}`} style={{ width: l, height: l }} />
)

/** El nombre de la barbería: en el menú del celular y arriba de la barra en computadora. */
export const Logo: React.FC = () => <img src={imagen('logo')} alt="UMBRA Barbería" width={400} height={110} draggable={false} className="nv-logo" />

// ---------- piezas ----------
type BotonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { tipo?: 'negro' | 'gris' | 'rojo' | 'rojo-c' | 'texto' | 'texto-rojo'; ocupado?: boolean }
export const Boton: React.FC<BotonProps> = ({ tipo = 'negro', ocupado = false, disabled, children, className = '', ...resto }) => (
  <button type="button" {...resto} disabled={disabled || ocupado} aria-busy={ocupado || undefined} className={`nv-boton nv-${tipo} ${className}`}>
    {ocupado ? <span className="nv-giro" role="status" aria-label="Guardando" /> : children}
  </button>
)
export const Redondo: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { i: NombreIcono; e: string; t?: number; negro?: boolean }> = ({ i, e, t = 20, negro, className = '', ...resto }) => (
  <button type="button" aria-label={e} title={e} {...resto} className={`nv-redondo ${negro ? 'nv-redondo-negro' : ''} ${className}`}><Icono n={i} t={t} /></button>
)
/** Encabezado de una pantalla secundaria. */
export const Cabeza: React.FC<{ titulo: React.ReactNode; sub?: string; cerrar?: boolean; children?: React.ReactNode }> = ({ titulo, sub, cerrar, children }) => {
  const { atras } = useNav()
  const lugar = useContext(Lugar)
  if (lugar === 'seccion') return <header className="nv-titulo"><h1>{titulo}</h1>{children}</header>
  const x = cerrar || lugar === 'panel'
  return (
    <header className="nv-cabeza">
      <Redondo i={x ? 'cerrar' : 'atras'} e={x ? 'Cerrar' : 'Regresar'} onClick={atras} />
      <div className="nv-cabeza-t"><h1>{titulo}</h1>{sub && <p>{sub}</p>}</div>
      <span className="nv-cabeza-d">{children}</span>
    </header>
  )
}
/** El busto de un barbero: verde si es gerente. */
export const Busto: React.FC<{ gerente?: boolean; l: number }> = ({ gerente, l }) => <Img n={gerente ? 'gerente' : 'barberos'} l={l} />
export const Avatar: React.FC<{ nombre: string; l?: number }> = ({ nombre, l = 48 }) => (
  <span aria-hidden="true" className="nv-avatar" style={{ width: l, height: l, fontSize: Math.round(l * 0.34) }}>{iniciales(nombre) || <Icono n="persona" t={Math.round(l * 0.45)} />}</span>
)
export const Chip: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean }> = ({ on, className = '', ...resto }) => (
  <button type="button" aria-pressed={on} {...resto} className={`nv-chip ${on ? 'nv-on' : ''} ${className}`} />
)
export const Interruptor: React.FC<{ on: boolean; cambia: (on: boolean) => void; disabled?: boolean; children: React.ReactNode }> = ({ on, cambia, disabled, children }) => (
  <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => cambia(!on)} className="nv-inter"><span>{children}</span><i /></button>
)
const ROTULOS: Record<EstadoCita, [string, string] | null> = {
  asistio: ['Asistió', 'verde'], falta: ['Inasistencia', 'rojo'], 'sin-registrar': ['Sin registrar', 'ambar'], cancelada: ['Cancelada', 'gris'], proxima: null, servicio: null,
}
export const Rotulo: React.FC<{ tono: string; children: React.ReactNode }> = ({ tono, children }) => <span className={`nv-rotulo nv-r-${tono}`}>{children}</span>
export const EstadoDe: React.FC<{ cita: CitaAdmin; ahora: number }> = ({ cita, ahora }) => {
  const r = ROTULOS[estadoCita(cita, ahora)]
  return r ? <Rotulo tono={r[1]}>{r[0]}</Rotulo> : null
}
/** Quiénes se reparten hoy la hora de cada cita. */
export const useTurno = (): string[] => {
  const { records, currentDate } = usePos()
  return turnoDelDia(currentDate, records[currentDate]?.barberSelectionDefault)
}
export const Barras: React.FC<{ minutos: number }> = ({ minutos }) => {
  const turno = useTurno()
  return <div className="nv-fases" aria-hidden="true">{avanceFases(minutos, turno.length).map((x, i) => <span key={i}><i style={{ width: `${x}%` }} /></span>)}</div>
}
export const Vacio: React.FC<{ titulo: string; children?: React.ReactNode }> = ({ titulo, children }) => <div className="nv-vacio"><h2>{titulo}</h2>{children && <p>{children}</p>}</div>
export const Cargando: React.FC<{ filas?: number }> = ({ filas = 5 }) => (
  <div role="status" aria-label="Cargando" className="nv-cargando">{Array.from({ length: filas }, (_, i) => <span key={i} />)}</div>
)
export const Falla: React.FC<{ children: string }> = ({ children }) => (children ? <p role="alert" className="nv-error">{children}</p> : null)
export const Buscador: React.FC<{ valor: string; cambia: (x: string) => void; pista: string; enfocar?: boolean }> = ({ valor, cambia, pista, enfocar }) => (
  <label className="nv-buscador">
    <Icono n="buscar" color="#6b6b6b" />
    <input type="search" value={valor} onChange={(e) => cambia(e.target.value)} placeholder={pista} aria-label={pista} autoComplete="off" autoFocus={enfocar} />
    {valor && <button type="button" aria-label="Borrar búsqueda" onClick={() => cambia('')}><Icono n="cerrar" t={16} /></button>}
  </label>
)
const copiar = async (texto: string) => {
  try { await navigator.clipboard.writeText(texto) } catch {
    // Sin permiso del navegador se copia desde un campo escondido.
    const e = document.createElement('textarea')
    e.value = texto
    e.style.cssText = 'position:fixed;top:0;opacity:0'
    document.body.append(e)
    e.select()
    const bien = document.execCommand('copy')
    e.remove()
    if (!bien) throw new Error('No se pudo copiar')
  }
}
/** El teléfono solo lo ve el administrador. El número se puede seleccionar y el botón lo copia. */
export const Telefono: React.FC<{ t?: string | null }> = ({ t }) => {
  const { avisa } = useNav()
  const [hecho, setHecho] = useState(false)
  useEffect(() => { if (!hecho) return; const r = window.setTimeout(() => setHecho(false), 1_600); return () => window.clearTimeout(r) }, [hecho])
  if (!t) return null
  return (
    <p className="nv-tel">
      <span>{telefonoCorto(t)}</span>
      <Redondo i={hecho ? 'listo' : 'copiar'} t={18} e="Copiar el teléfono" onClick={() => { void copiar(digitos(t).slice(-10)).then(() => setHecho(true), () => avisa('No se pudo copiar el teléfono', { mal: true })) }} />
    </p>
  )
}
/** Accesos grandes debajo de una ficha: llamar, chat, perfil. */
export const Atajos: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="nv-atajos">{children}</div>
export const Atajo: React.FC<{ i: NombreIcono; t: string; tel?: string; onClick?: () => void }> = ({ i, t, tel, onClick }) => {
  const dentro = <><Icono n={i} t={22} />{t}</>
  return tel ? <a href={enlaceTel(tel)}>{dentro}</a> : <button type="button" onClick={onClick}>{dentro}</button>
}
/** Sección contraída que se abre al tocarla; cerrada ya dice lo principal. */
export const Pliegue: React.FC<{ n: string; titulo: string; valor: string; mal?: boolean; children: React.ReactNode }> = ({ n, titulo, valor, mal, children }) => {
  const [abierto, setAbierto] = useState(false)
  const id = useId()
  return (
    <section className={`nv-pliegue ${abierto ? 'nv-abierto' : ''}`}>
      <button type="button" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto(!abierto)}>
        <Img n={n} l={44} /><span>{titulo}</span><b className={mal ? 'nv-m-mal' : ''}>{valor}</b><Icono n="sigue" t={18} color="#8a8a8a" />
      </button>
      {abierto && <div id={id}>{children}</div>}
    </section>
  )
}
/** Total en grande con su dibujo. El tamaño baja con el largo de la cantidad para que siempre quepa. */
export const Cifra: React.FC<{ rotulo: string; monto: string; n: string; l?: number; children?: React.ReactNode }> = ({ rotulo, monto, n, l = 84, children }) => (
  <section className="nv-cifra"><div><p>{rotulo}</p><b style={{ '--n': monto.length } as React.CSSProperties}>{monto}</b>{children && <small>{children}</small>}</div><Img n={n} l={l} /></section>
)
export const Fila: React.FC<{ onClick?: () => void; children: React.ReactNode; clase?: string; e?: string }> = ({ onClick, children, clase = '', e }) => (onClick
  ? <button type="button" onClick={onClick} aria-label={e} className={`nv-fila ${clase}`}>{children}<Icono n="sigue" t={16} color="#b5b5b5" /></button>
  : <div className={`nv-fila ${clase}`}>{children}</div>)
export const Texto: React.FC<{ a: React.ReactNode; b?: React.ReactNode; clase?: string }> = ({ a, b, clase = '' }) => <span className={`nv-texto ${clase}`}><b>{a}</b>{b ? <small>{b}</small> : null}</span>
export const Par: React.FC<{ a: React.ReactNode; b: React.ReactNode; fuerte?: boolean }> = ({ a, b, fuerte }) => <p className={`nv-par ${fuerte ? 'nv-par-f' : ''}`}><span>{a}</span><b>{b}</b></p>

/** Hoja que sube desde abajo (en computadora, al centro). Se cierra con Escape, tocando fuera o con el botón de regresar del teléfono. */
export const Hoja: React.FC<{ titulo?: string; sub?: React.ReactNode; e?: string; cierra: () => void; children: React.ReactNode }> = ({ titulo, sub, e, cierra, children }) => {
  const { registraHoja, raizHojas } = useNav()
  const id = useId()
  const panel = useRef<HTMLElement>(null)
  const cerrar = useRef(cierra)
  useEffect(() => { cerrar.current = cierra })
  useEffect(() => registraHoja(() => cerrar.current()), [registraHoja])
  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true })
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); cerrar.current(); return }
      if (ev.key !== 'Tab' || !panel.current) return
      const l = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,a[href]')]
      if (!l.length) return
      const [uno, fin] = [l[0], l[l.length - 1]]
      if (ev.shiftKey && (document.activeElement === uno || document.activeElement === panel.current)) { ev.preventDefault(); fin.focus() } else if (!ev.shiftKey && document.activeElement === fin) { ev.preventDefault(); uno.focus() }
    }
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('keydown', tecla); previo?.focus?.({ preventScroll: true }) }
  }, [])
  if (!raizHojas) return null
  return createPortal(
    <div className="nv-velo">
      <button type="button" tabIndex={-1} aria-hidden="true" className="nv-fuera" onClick={cierra} />
      <section ref={panel} role="dialog" aria-modal="true" aria-labelledby={titulo ? id : undefined} aria-label={titulo ? undefined : e} tabIndex={-1} className="nv-hoja">
        <Redondo i="cerrar" e="Cerrar" t={18} onClick={cierra} className="nv-hoja-x" />
        {titulo && <h2 id={id}>{titulo}</h2>}
        {sub && <p className="nv-hoja-s">{sub}</p>}
        {children}
      </section>
    </div>, raizHojas,
  )
}
/** Pregunta con dos salidas. La acción muestra su propio error sin cerrar la hoja. */
export const Pregunta: React.FC<{ titulo: string; sub: React.ReactNode; si: string; rojo?: boolean; hacer: () => Promise<unknown>; cierra: () => void; children?: React.ReactNode; falta?: boolean }> = ({ titulo, sub, si, rojo, hacer, cierra, children, falta }) => {
  const { ocupado, error, haz } = useAccion()
  return (
    <Hoja titulo={titulo} sub={sub} cierra={() => { if (!ocupado) cierra() }}>
      {children}
      <Falla>{error}</Falla>
      <div className="nv-pila">
        <Boton tipo={rojo ? 'rojo' : 'negro'} ocupado={ocupado} disabled={falta} onClick={() => { void haz(hacer).then((bien) => { if (bien) cierra() }) }}>{si}</Boton>
        <Boton tipo="gris" disabled={ocupado} onClick={cierra}>Regresar</Boton>
      </div>
    </Hoja>
  )
}
