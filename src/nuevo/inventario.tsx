// Inventario: insumos de la barbería y productos para venta, su consumo, y las fallas de las herramientas.
import React, { useEffect, useRef, useState } from 'react'
import { usePos } from '../context/PosContext'
import { esAdmin } from '../utils/adminAuth'
import {
  anularMovimiento, borrarMovimiento, getFallas, getInventario, ponerMinimo, registrarConsumo, registrarExistencia, reportarFalla, resolverFalla,
  type ArticuloInventario, type Destino, type Falla as Reporte, type MovimientoInventario,
} from '../utils/adminApi'
import { createRecordId } from '../utils/formatting'
import { Boton, Cabeza, Cargando, Chip, Falla, Hoja, Img, Par, Pregunta, Redondo, Rotulo, Vacio, refresca, useAccion, useDatos, useNav } from './base'
import { momento } from './reglas'

/** El mismo identificador mientras se reintente lo mismo: si se perdió la respuesta, no se registra dos veces. */
const useRegistroId = () => {
  const ultimo = useRef({ de: '', id: '' })
  return (de: unknown[]) => {
    const clave = JSON.stringify(de)
    if (ultimo.current.de !== clave) ultimo.current = { de: clave, id: createRecordId() }
    return ultimo.current.id
  }
}

export type IdApartado = 'trabajo' | 'limpieza' | 'venta' | 'fallas' | 'movimientos'
const APARTADOS: Record<IdApartado, [titulo: string, dibujo: string]> = {
  trabajo: ['Insumos de trabajo', 'inv_cool_care'], limpieza: ['Limpieza', 'inv_cloro'], venta: ['Productos para venta', 'polvo'],
  fallas: ['Fallas de herramientas', 'her_clipper'], movimientos: ['Movimientos', 'registros'],
}
const DESTINOS: Record<Destino, string> = { uso: 'En la barbería', venta: 'Para venta' }
const imagenDe = (id: string) => (id === 'polvo' ? 'polvo' : `inv_${id}`)
const quienes = (x: 'admin' | 'gerente') => (x === 'admin' ? 'Administrador' : 'Gerente')
const en = (a: ArticuloInventario, destino: Destino) => a.existencias.find((x) => x.destino === destino)?.cantidad ?? null

export const useFallas = (pide: boolean) => useDatos(pide ? 'fallas' : '', async () => (await getFallas()).fallas, 30_000)
/** Cuántos productos están por acabarse, para el punto rojo del menú. */
export const usePorAcabarse = () => (useDatos('inventario', getInventario, 60_000).datos?.articulos || []).filter((a) => a.existencias.some((x) => x.bajo)).length

/** Cuántos quedan, dicho en pocas palabras. El color solo avisa de lo que hay que atender. */
const Quedan: React.FC<{ n: number | null; venta?: boolean; bajo?: boolean }> = ({ n, venta, bajo }) => (
  n === null ? <small>Sin contar</small>
    : n < 0 ? <small className="nv-inv-ojo">Hay que volver a contar</small>
      : n === 0 ? <small className="nv-inv-mal">Agotado</small>
        : bajo ? <small className="nv-inv-mal">{n === 1 ? 'Queda 1' : `Quedan ${n}`}</small>
          : <small><b>{n}</b> {venta ? 'para venta' : n === 1 ? 'disponible' : 'disponibles'}</small>
)
const avisaCuando = (minimo: number) => (minimo ? `Queden ${minimo} o menos` : 'Se acabe')

const Cuantos: React.FC<{ n: string; pon: (x: string) => void; min: number; max: number }> = ({ n, pon, min, max }) => (
  <div className="nv-inv-cuantos">
    <Redondo i="menos" t={22} e="Quitar uno" disabled={Number(n) <= min} onClick={() => pon(String(Math.max(min, Number(n) - 1)))} />
    <input inputMode="numeric" aria-label="Cantidad" value={n} onFocus={(e) => e.target.select()} onChange={(e) => pon(e.target.value.replace(/\D/g, '').slice(0, 3))} />
    <Redondo i="mas" t={22} e="Agregar uno" disabled={Number(n) >= max} onClick={() => pon(String(Math.min(max, Number(n || 0) + 1)))} />
  </div>
)

type Modo = '' | 'surtir' | 'contar' | 'minimo'
/** La hoja de un producto: cuántos hay, registrar lo que se usó y, para el administrador, sumar compras o corregir. */
const HojaArticulo: React.FC<{ a: ArticuloInventario; cierra: () => void }> = ({ a, cierra }) => {
  const admin = esAdmin()
  const { avisa } = useNav()
  const doble = a.existencias.length > 1
  const uso = en(a, 'uso')
  const [modo, setModo] = useState<Modo>('')
  const [destino, setDestino] = useState<Destino>('uso')
  const [n, setN] = useState('1')
  const registroId = useRegistroId()
  const { ocupado, error, haz, setError } = useAccion()
  const minimoDe = (d: Destino) => a.existencias.find((x) => x.destino === d)?.minimo ?? 0
  const abre = (x: Modo, d: Destino = destino) => { setError(''); setModo(x); setDestino(d); setN(x === 'contar' ? String(Math.max(0, en(a, d) ?? 0)) : x === 'minimo' ? String(minimoDe(d)) : '1') }
  const listo = (texto: string) => { refresca('inventario'); avisa(texto); cierra() }
  const consumir = () => haz(async () => { await registrarConsumo({ item: a.id, cantidad: Number(n), registroId: registroId(['consumo', n]) }); listo('Consumo registrado') }, 'No se pudo registrar el consumo.')
  const guardar = () => haz(async () => {
    if (modo === 'minimo') { await ponerMinimo({ item: a.id, destino, minimo: Number(n) }); listo('Aviso guardado'); return }
    await registrarExistencia(modo as 'surtir' | 'contar', { item: a.id, destino, cantidad: Number(n), registroId: registroId([modo, destino, n]) })
    listo(modo === 'surtir' ? 'Compra sumada' : 'Existencia guardada')
  })

  if (modo) {
    const actual = en(a, destino)
    return (
      <Hoja titulo={modo === 'surtir' ? 'Sumar compra' : modo === 'minimo' ? 'Aviso de pocas existencias' : actual === null ? 'Cuántos hay' : 'Corregir existencia'} sub={a.nombre} cierra={() => { if (!ocupado) cierra() }}>
        {doble && <div className="nv-inv-chips">{a.existencias.map((x) => <Chip key={x.destino} on={destino === x.destino} onClick={() => abre(modo === 'surtir' && x.cantidad === null ? 'contar' : modo, x.destino)}>{DESTINOS[x.destino]}</Chip>)}</div>}
        <p className="nv-inv-pregunta">{modo === 'surtir' ? '¿Cuántos se compraron?' : modo === 'minimo' ? '¿Desde cuántos quiere el aviso?' : '¿Cuántos hay ahora?'}</p>
        <Cuantos n={n} pon={setN} min={modo === 'surtir' ? 1 : 0} max={999} />
        {modo === 'minimo' && <p className="nv-nota-g nv-inv-nota">Se avisará cuando {avisaCuando(Number(n)).toLowerCase()}: punto rojo en el menú y correo a umbrabarbershop@gmail.com.</p>}
        <Falla>{error}</Falla>
        <div className="nv-pila">
          <Boton ocupado={ocupado} disabled={n === '' || (modo === 'surtir' && Number(n) < 1)} onClick={() => { void guardar() }}>Guardar</Boton>
          <Boton tipo="gris" disabled={ocupado} onClick={() => abre('')}>Regresar</Boton>
        </div>
      </Hoja>
    )
  }
  const sinContar = a.existencias.filter((x) => x.cantidad === null)
  const contado = a.existencias.find((x) => x.cantidad !== null)
  return (
    <Hoja e={a.nombre} cierra={() => { if (!ocupado) cierra() }}>
      <div className="nv-inv-ficha"><Img n={imagenDe(a.id)} l={132} /><h2>{a.nombre}</h2></div>
      <div className="nv-inv-cuentas">
        {a.existencias.map((x) => <Par key={x.destino} a={doble ? DESTINOS[x.destino] : 'Quedan'} b={x.cantidad === null ? 'Sin contar' : x.bajo ? <span className="nv-inv-mal">{x.cantidad}</span> : x.cantidad} />)}
      </div>
      {admin && a.existencias.map((x) => (
        <button key={x.destino} type="button" className="nv-inv-minimo" onClick={() => abre('minimo', x.destino)}>
          <span>Avisar cuando{doble ? ` (${DESTINOS[x.destino].toLowerCase()})` : ''}</span><b>{avisaCuando(x.minimo)}</b>
        </button>
      ))}
      {uso !== null && uso > 0 && (
        <>
          <p className="nv-inv-pregunta">¿Cuántos se usaron?</p>
          <Cuantos n={n} pon={setN} min={1} max={uso} />
        </>
      )}
      <Falla>{error}</Falla>
      <div className="nv-pila">
        {uso !== null && uso > 0 && <Boton ocupado={ocupado} disabled={Number(n) < 1 || Number(n) > uso} onClick={() => { void consumir() }}>Registrar consumo</Boton>}
        {admin && sinContar.length > 0 && <Boton tipo={contado ? 'gris' : 'negro'} onClick={() => abre('contar', sinContar[0].destino)}>Capturar cuántos hay</Boton>}
        {admin && contado && <Boton tipo="gris" onClick={() => abre('surtir', contado.destino)}>Sumar compra</Boton>}
        {admin && contado && <Boton tipo="texto" onClick={() => abre('contar', contado.destino)}>Corregir existencia</Boton>}
      </div>
      {!admin && sinContar.some((x) => x.destino === 'uso') && <p className="nv-nota-g nv-inv-nota">El administrador debe capturar cuántos hay para poder registrar el consumo.</p>}
    </Hoja>
  )
}

/** Dejar presionado (o clic derecho en la computadora). Un toque normal sigue haciendo lo de siempre. */
const useMantener = (alMantener: () => void, alTocar: () => void) => {
  const reloj = useRef(0)
  const desde = useRef({ x: 0, y: 0 })
  const ya = useRef(false)
  const suelta = () => window.clearTimeout(reloj.current)
  useEffect(() => suelta, [])
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      ya.current = false
      desde.current = { x: e.clientX, y: e.clientY }
      suelta()
      reloj.current = window.setTimeout(() => { ya.current = true; alMantener() }, 500)
    },
    onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - desde.current.x, e.clientY - desde.current.y) > 10) suelta() },
    onPointerUp: suelta,
    onPointerLeave: suelta,
    onPointerCancel: suelta,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); suelta(); if (!ya.current) { ya.current = true; alMantener() } },
    onClick: () => { if (!ya.current) alTocar(); ya.current = false },
  }
}

const FilaBorrable: React.FC<{ borra: () => void; toca: () => void; children: React.ReactNode }> = ({ borra, toca, children }) => (
  <button type="button" className="nv-gasto nv-mantiene" {...useMantener(borra, toca)}>{children}</button>
)

const PRIMEROS = 5
const Movimientos: React.FC<{ lista: MovimientoInventario[]; articulos: ArticuloInventario[] }> = ({ lista, articulos }) => {
  const { currentDate } = usePos()
  const { avisa } = useNav()
  const [cuantos, setCuantos] = useState(PRIMEROS)
  const [anula, setAnula] = useState<MovimientoInventario | null>(null)
  const [borra, setBorra] = useState<MovimientoInventario | null>(null)
  const admin = esAdmin()
  if (!lista.length) return <Vacio titulo="Sin movimientos">Aquí aparecerá lo que se compre, se cuente o se use.</Vacio>
  const nombre = (m: MovimientoInventario) => {
    const a = articulos.find((x) => x.id === m.item)
    return a ? `${a.nombre}${a.existencias.length > 1 ? `, ${DESTINOS[m.destino].toLowerCase()}` : ''}` : m.item
  }
  const cifra = (m: MovimientoInventario) => (m.tipo === 'consumo' ? `−${m.cantidad}` : m.tipo === 'entrada' ? `+${m.cantidad}` : `Hay ${m.cantidad}`)
  const que = { consumo: 'Consumo', entrada: 'Compra', conteo: 'Conteo' }
  return (
    <>
      <div className="nv-inv-movs">
        {lista.slice(0, cuantos).map((m) => {
          const dentro = (
            <>
              <span><b>{nombre(m)}</b><b className={m.anulado ? 'nv-inv-tachado' : ''}>{cifra(m)}</b></span>
              <small>{m.anulado ? 'Anulado. ' : ''}{que[m.tipo]}, {quienes(m.hechoPor).toLowerCase()}<br />{momento(m.creado, currentDate)}</small>
              {m.puedeAnular && <em>Anular</em>}
            </>
          )
          if (admin) return <FilaBorrable key={m.id} borra={() => setBorra(m)} toca={() => { if (m.puedeAnular) setAnula(m) }}>{dentro}</FilaBorrable>
          return m.puedeAnular
            ? <button key={m.id} type="button" className="nv-gasto" onClick={() => setAnula(m)}>{dentro}</button>
            : <div key={m.id} className="nv-gasto">{dentro}</div>
        })}
        {lista.length > cuantos && <Boton tipo="gris" className="nv-mas" onClick={() => setCuantos(cuantos + 10)}>Ver más</Boton>}
      </div>
      {anula && (
        <Pregunta titulo="¿Anular este movimiento?" sub={<>{nombre(anula)}: {cifra(anula)}<br />{momento(anula.creado, currentDate)}</>} si="Anular movimiento" rojo cierra={() => setAnula(null)}
          hacer={async () => { await anularMovimiento(anula.id); refresca('inventario'); avisa('Movimiento anulado') }} />
      )}
      {borra && (
        <Pregunta titulo="¿Borrar este movimiento?" sub={<>{nombre(borra)}: {cifra(borra)}<br />{momento(borra.creado, currentDate)}{!borra.anulado && <><br />Las existencias se calculan de nuevo sin él.</>}</>} si="Borrar movimiento" rojo cierra={() => setBorra(null)}
          hacer={async () => { await borrarMovimiento(borra.id); refresca('inventario'); avisa('Movimiento borrado') }} />
      )}
    </>
  )
}

// ---------- fallas de herramientas ----------
const HERRAMIENTAS: Array<[string, string]> = [
  ['clipper', 'Clipper'], ['trimmer', 'Trimmer'], ['shaver', 'Shaver'], ['tijeras', 'Tijeras'], ['porta_navajas', 'Porta navajas'],
  ['peinetas', 'Peineta'], ['bledo', 'Bledo'], ['cepillos', 'Cepillo'], ['bledo_cepillo', 'Bledo/cepillo'], ['atomizador', 'Atomizador'], ['secadora', 'Secadora'], ['otra', 'Otra herramienta'],
]
const MEDIDAS = ['0.5', '1', '1.5', '2', '3', '4']
const dibujoDe = (id: string) => (id === 'otra' ? 'fallas' : `her_${id}`)
export const herramientaDe = (x: Pick<Reporte, 'herramienta' | 'medida' | 'otra'>) => (
  x.herramienta === 'otra' ? x.otra || 'Otra herramienta'
    : `${HERRAMIENTAS.find(([id]) => id === x.herramienta)?.[1] || x.herramienta}${x.medida ? ` del ${x.medida}` : ''}`
)
const RESUELTAS_A_LA_VISTA = 3

/** La hoja de una herramienta: sus fallas, marcarlas resueltas y reportar una nueva. */
const HojaHerramienta: React.FC<{ id: string; nombre: string; reportes: Reporte[]; cierra: () => void }> = ({ id, nombre, reportes, cierra }) => {
  const admin = esAdmin()
  const { currentDate } = usePos()
  const { avisa } = useNav()
  const [nueva, setNueva] = useState(false)
  const [resuelve, setResuelve] = useState<Reporte | null>(null)
  const [medida, setMedida] = useState('')
  const [otra, setOtra] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const registroId = useRegistroId()
  const { ocupado, error, haz, setError } = useAccion()
  const falta = (id === 'peinetas' && !medida) || (id === 'otra' && !otra.trim()) || descripcion.trim().length < 3
  const envia = () => haz(async () => {
    await reportarFalla({ herramienta: id, medida, otra: otra.trim(), descripcion: descripcion.trim(), registroId: registroId([id, medida, otra, descripcion]) })
    refresca('fallas'); avisa('Falla reportada'); cierra()
  }, 'No se pudo enviar el reporte.')
  const pendientes = reportes.filter((x) => !x.resuelta)
  const vistas = [...pendientes, ...reportes.filter((x) => x.resuelta).slice(0, RESUELTAS_A_LA_VISTA)]

  if (resuelve) {
    return (
      <Pregunta titulo="¿Marcar como resuelta?" sub={<>{herramientaDe(resuelve)}<br />{resuelve.descripcion}</>} si="Marcar resuelta" cierra={() => setResuelve(null)}
        hacer={async () => { await resolverFalla(resuelve.id); refresca('fallas'); avisa('Falla resuelta') }} />
    )
  }
  if (nueva) {
    return (
      <Hoja titulo="Reportar falla" sub={nombre} cierra={() => { if (!ocupado) cierra() }}>
        {id === 'peinetas' && (
          <>
            <p className="nv-inv-pregunta">Medida</p>
            <div className="nv-inv-chips">{MEDIDAS.map((m) => <Chip key={m} on={medida === m} onClick={() => setMedida(m)}>{m}</Chip>)}</div>
          </>
        )}
        {id === 'otra' && <input value={otra} onChange={(e) => setOtra(e.target.value)} maxLength={60} aria-label="Cuál herramienta" placeholder="¿Cuál herramienta?" className="nv-campo nv-inv-otra" />}
        <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={3} maxLength={500} aria-label="Descripción de la falla" placeholder="¿Qué falla presenta?" className="nv-campo nv-area" />
        <Falla>{error}</Falla>
        <div className="nv-pila">
          <Boton ocupado={ocupado} disabled={falta} onClick={() => { void envia() }}>Enviar reporte</Boton>
          <Boton tipo="gris" disabled={ocupado} onClick={() => { setError(''); setNueva(false) }}>Regresar</Boton>
        </div>
      </Hoja>
    )
  }
  return (
    <Hoja e={nombre} cierra={cierra}>
      <div className="nv-inv-ficha"><Img n={dibujoDe(id)} l={132} /><h2>{nombre}</h2></div>
      {!vistas.length && <p className="nv-nota-g nv-inv-nota">Sin fallas reportadas.</p>}
      <div className="nv-inv-fallas-l">
        {vistas.map((x) => (
          <article key={x.id} className={`nv-inv-falla ${x.resuelta ? 'nv-inv-vieja' : ''}`}>
            <header><h2>{herramientaDe(x)}</h2><Rotulo tono={x.resuelta ? 'verde' : 'ambar'}>{x.resuelta ? 'Resuelta' : 'Pendiente'}</Rotulo></header>
            <p>{x.descripcion}</p>
            <small>Reportó: {quienes(x.hechoPor).toLowerCase()}<br />{momento(x.creado, currentDate)}</small>
            {admin && !x.resuelta && <Boton tipo="gris" onClick={() => setResuelve(x)}>Marcar resuelta</Boton>}
          </article>
        ))}
      </div>
      <div className="nv-pila"><Boton onClick={() => setNueva(true)}>Reportar falla</Boton></div>
    </Hoja>
  )
}

const Herramientas: React.FC = () => {
  const { datos, error } = useFallas(true)
  const [abierta, setAbierta] = useState('')
  const reportes = datos || []
  const elegida = HERRAMIENTAS.find(([id]) => id === abierta)
  return (
    <>
      <Falla>{datos ? '' : error}</Falla>
      <div className="nv-invs">
        {HERRAMIENTAS.map(([id, nombre]) => {
          const n = reportes.filter((x) => x.herramienta === id && !x.resuelta).length
          return (
            <button key={id} type="button" className="nv-inv" onClick={() => setAbierta(id)}>
              <Img n={dibujoDe(id)} l={104} /><b>{nombre}</b>
              {n ? <small className="nv-inv-mal">{n === 1 ? '1 pendiente' : `${n} pendientes`}</small> : <small>Sin fallas</small>}
            </button>
          )
        })}
      </div>
      {elegida && <HojaHerramienta key={elegida[0]} id={elegida[0]} nombre={elegida[1]} reportes={reportes.filter((x) => x.herramienta === elegida[0])} cierra={() => setAbierta('')} />}
    </>
  )
}

// ---------- los apartados ----------
const destinoDe = (id: IdApartado): Destino => (id === 'venta' ? 'venta' : 'uso')
const productosDe = (id: IdApartado, articulos: ArticuloInventario[]) => (
  articulos.filter((a) => (id === 'venta' ? a.existencias.some((x) => x.destino === 'venta') : a.grupo === id))
)
/** Lo que dice la tarjeta de un apartado: primero lo que hay que atender. */
const resumen = (lista: ArticuloInventario[], destino: Destino) => {
  const cuantas = lista.map((a) => en(a, destino))
  const agotados = cuantas.filter((n) => n !== null && n === 0).length
  const recontar = cuantas.filter((n) => n !== null && n < 0).length
  const sin = cuantas.filter((n) => n === null).length
  const pocos = lista.filter((a) => a.existencias.some((x) => x.destino === destino && x.bajo)).length
  const texto = recontar ? 'Recontar' : pocos > agotados ? `${pocos} por acabarse` : agotados ? `${agotados} ${agotados === 1 ? 'agotado' : 'agotados'}`
    : sin ? `${sin} sin contar` : `${lista.length} ${lista.length === 1 ? 'producto' : 'productos'}`
  return { texto, mal: pocos + recontar > 0 }
}

export const Inventario: React.FC = () => {
  const { ir } = useNav()
  const { datos, error } = useDatos('inventario', getInventario)
  const fallas = useFallas(true)
  const pendientes = (fallas.datos || []).filter((x) => !x.resuelta).length
  const tarjeta = (id: IdApartado, { texto, mal }: { texto: string; mal: boolean }) => (
    <button key={id} type="button" className="nv-inv" onClick={() => ir({ s: 'apartado', id })}>
      <Img n={APARTADOS[id][1]} l={88} /><b>{APARTADOS[id][0]}</b><small className={mal ? 'nv-inv-mal' : ''}>{texto}</small>
    </button>
  )
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Inventario</h1></header>
      <main className="nv-con-nav">
        <Falla>{datos ? '' : error}</Falla>
        {!datos && !error && <Cargando filas={4} />}
        {datos && (
          <div className="nv-invs nv-inv-inicio">
            {(['trabajo', 'limpieza', 'venta'] as const).map((id) => tarjeta(id, resumen(productosDe(id, datos.articulos), destinoDe(id))))}
            {tarjeta('fallas', { texto: !fallas.datos ? ' ' : pendientes ? (pendientes === 1 ? '1 pendiente' : `${pendientes} pendientes`) : 'Sin fallas', mal: pendientes > 0 })}
            {datos.movimientos.length > 0 && tarjeta('movimientos', { texto: `${datos.movimientos.length} ${datos.movimientos.length === 1 ? 'registrado' : 'registrados'}`, mal: false })}
          </div>
        )}
      </main>
    </div>
  )
}

const Productos: React.FC<{ id: IdApartado }> = ({ id }) => {
  const { datos, error } = useDatos('inventario', getInventario)
  const [abierto, setAbierto] = useState('')
  const destino = destinoDe(id)
  const articulos = datos?.articulos || []
  const elegido = articulos.find((a) => a.id === abierto)
  if (!datos) return error ? <Falla>{error}</Falla> : <Cargando filas={4} />
  if (id === 'movimientos') return <Movimientos lista={datos.movimientos} articulos={articulos} />
  return (
    <>
      <div className="nv-invs">
        {productosDe(id, articulos).map((a) => (
          <button key={a.id} type="button" className="nv-inv" onClick={() => setAbierto(a.id)}>
            <Img n={imagenDe(a.id)} l={104} /><b>{a.nombre}</b><Quedan n={en(a, destino)} venta={destino === 'venta'} bajo={a.existencias.find((x) => x.destino === destino)?.bajo} />
          </button>
        ))}
      </div>
      {elegido && <HojaArticulo key={elegido.id} a={elegido} cierra={() => setAbierto('')} />}
    </>
  )
}

export const ApartadoInventario: React.FC<{ id: IdApartado }> = ({ id }) => (
  <div className="nv-pan">
    <Cabeza titulo={APARTADOS[id][0]} />
    <main className="nv-aire">{id === 'fallas' ? <Herramientas /> : <Productos id={id} />}</main>
  </div>
)
