// Inventario: insumos de la barbería y productos para venta, su consumo, y las fallas de las herramientas.
import React, { useRef, useState } from 'react'
import { usePos } from '../context/PosContext'
import { esAdmin } from '../utils/adminAuth'
import {
  anularMovimiento, getFallas, getInventario, registrarConsumo, registrarExistencia, reportarFalla, resolverFalla,
  type ArticuloInventario, type Destino, type Falla as Reporte, type MovimientoInventario,
} from '../utils/adminApi'
import { createRecordId } from '../utils/formatting'
import { Boton, Cabeza, Cargando, Chip, Falla, Hoja, Img, Par, Pregunta, Redondo, Rotulo, Texto, Vacio, refresca, useAccion, useDatos, useNav } from './base'
import { Icono } from './iconos'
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

const GRUPOS: Array<[ArticuloInventario['grupo'], string]> = [['trabajo', 'Insumos de trabajo'], ['limpieza', 'Limpieza']]
const DESTINOS: Record<Destino, string> = { uso: 'En la barbería', venta: 'Para venta' }
const imagenDe = (id: string) => (id === 'polvo' ? 'polvo' : `inv_${id}`)
const quienes = (x: 'admin' | 'gerente') => (x === 'admin' ? 'Administrador' : 'Gerente')
const en = (a: ArticuloInventario, destino: Destino) => a.existencias.find((x) => x.destino === destino)?.cantidad ?? null

export const useFallas = (pide: boolean) => useDatos(pide ? 'fallas' : '', async () => (await getFallas()).fallas, 30_000)

/** Cuántos quedan, dicho en pocas palabras. El color solo avisa de lo que hay que atender. */
const Quedan: React.FC<{ n: number | null; venta?: boolean }> = ({ n, venta }) => (
  n === null ? <small>Sin contar</small>
    : n < 0 ? <small className="nv-inv-ojo">Hay que volver a contar</small>
      : n === 0 ? <small className="nv-inv-mal">Agotado</small>
        : <small><b>{n}</b> {venta ? 'para venta' : n === 1 ? 'disponible' : 'disponibles'}</small>
)

const Cuantos: React.FC<{ n: string; pon: (x: string) => void; min: number; max: number }> = ({ n, pon, min, max }) => (
  <div className="nv-inv-cuantos">
    <Redondo i="menos" t={22} e="Quitar uno" disabled={Number(n) <= min} onClick={() => pon(String(Math.max(min, Number(n) - 1)))} />
    <input inputMode="numeric" aria-label="Cantidad" value={n} onFocus={(e) => e.target.select()} onChange={(e) => pon(e.target.value.replace(/\D/g, '').slice(0, 3))} />
    <Redondo i="mas" t={22} e="Agregar uno" disabled={Number(n) >= max} onClick={() => pon(String(Math.min(max, Number(n || 0) + 1)))} />
  </div>
)

type Modo = '' | 'surtir' | 'contar'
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
  const abre = (x: Modo, d: Destino = destino) => { setError(''); setModo(x); setDestino(d); setN(x === 'contar' ? String(Math.max(0, en(a, d) ?? 0)) : '1') }
  const listo = (texto: string) => { refresca('inventario'); avisa(texto); cierra() }
  const consumir = () => haz(async () => { await registrarConsumo({ item: a.id, cantidad: Number(n), registroId: registroId(['consumo', n]) }); listo('Consumo registrado') }, 'No se pudo registrar el consumo.')
  const guardar = () => haz(async () => {
    await registrarExistencia(modo as 'surtir' | 'contar', { item: a.id, destino, cantidad: Number(n), registroId: registroId([modo, destino, n]) })
    listo(modo === 'surtir' ? 'Compra sumada' : 'Existencia guardada')
  })

  if (modo) {
    const actual = en(a, destino)
    return (
      <Hoja titulo={modo === 'surtir' ? 'Sumar compra' : actual === null ? 'Cuántos hay' : 'Corregir existencia'} sub={a.nombre} cierra={() => { if (!ocupado) cierra() }}>
        {doble && <div className="nv-inv-chips">{a.existencias.map((x) => <Chip key={x.destino} on={destino === x.destino} onClick={() => abre(modo === 'surtir' && x.cantidad === null ? 'contar' : modo, x.destino)}>{DESTINOS[x.destino]}</Chip>)}</div>}
        <p className="nv-inv-pregunta">{modo === 'surtir' ? '¿Cuántos se compraron?' : '¿Cuántos hay ahora?'}</p>
        <Cuantos n={n} pon={setN} min={modo === 'surtir' ? 1 : 0} max={999} />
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
        {a.existencias.map((x) => <Par key={x.destino} a={doble ? DESTINOS[x.destino] : 'Quedan'} b={x.cantidad === null ? 'Sin contar' : x.cantidad} />)}
      </div>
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

const PRIMEROS = 5
const Movimientos: React.FC<{ lista: MovimientoInventario[]; articulos: ArticuloInventario[] }> = ({ lista, articulos }) => {
  const { currentDate } = usePos()
  const { avisa } = useNav()
  const [cuantos, setCuantos] = useState(PRIMEROS)
  const [anula, setAnula] = useState<MovimientoInventario | null>(null)
  if (!lista.length) return null
  const nombre = (m: MovimientoInventario) => {
    const a = articulos.find((x) => x.id === m.item)
    return a ? `${a.nombre}${a.existencias.length > 1 ? `, ${DESTINOS[m.destino].toLowerCase()}` : ''}` : m.item
  }
  const cifra = (m: MovimientoInventario) => (m.tipo === 'consumo' ? `−${m.cantidad}` : m.tipo === 'entrada' ? `+${m.cantidad}` : `Hay ${m.cantidad}`)
  const que = { consumo: 'Consumo', entrada: 'Compra', conteo: 'Conteo' }
  return (
    <section>
      <h2 className="nv-h3">Movimientos</h2>
      <div className="nv-tarjeta">
        {lista.slice(0, cuantos).map((m) => {
          const dentro = (
            <>
              <span><b>{nombre(m)}</b><b className={m.anulado ? 'nv-inv-tachado' : ''}>{cifra(m)}</b></span>
              <small>{m.anulado ? 'Anulado. ' : ''}{que[m.tipo]}, {quienes(m.hechoPor).toLowerCase()}<br />{momento(m.creado, currentDate)}</small>
              {m.puedeAnular && <em>Anular</em>}
            </>
          )
          return m.puedeAnular
            ? <button key={m.id} type="button" className="nv-gasto" onClick={() => setAnula(m)}>{dentro}</button>
            : <div key={m.id} className="nv-gasto">{dentro}</div>
        })}
      </div>
      {lista.length > cuantos && <Boton tipo="gris" className="nv-mas" onClick={() => setCuantos(cuantos + 10)}>Ver más</Boton>}
      {anula && (
        <Pregunta titulo="¿Anular este movimiento?" sub={<>{nombre(anula)}: {cifra(anula)}<br />{momento(anula.creado, currentDate)}</>} si="Anular movimiento" rojo cierra={() => setAnula(null)}
          hacer={async () => { await anularMovimiento(anula.id); refresca('inventario'); avisa('Movimiento anulado') }} />
      )}
    </section>
  )
}

export const Inventario: React.FC = () => {
  const { ir } = useNav()
  const { datos, error } = useDatos('inventario', getInventario)
  const fallas = useFallas(true)
  const [abierto, setAbierto] = useState('')
  const articulos = datos?.articulos || []
  const elegido = articulos.find((a) => a.id === abierto)
  const pendientes = (fallas.datos || []).filter((x) => !x.resuelta).length
  const venta = articulos.filter((a) => a.existencias.some((x) => x.destino === 'venta'))
  const tarjeta = (a: ArticuloInventario, destino: Destino) => (
    <button key={`${a.id}-${destino}`} type="button" className="nv-inv" onClick={() => setAbierto(a.id)}>
      <Img n={imagenDe(a.id)} l={104} /><b>{a.nombre}</b><Quedan n={en(a, destino)} venta={destino === 'venta'} />
    </button>
  )
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Inventario</h1></header>
      <main className="nv-con-nav">
        <button type="button" className="nv-prod nv-inv-fallas" onClick={() => ir({ s: 'fallas' })}>
          <Img n="fallas" l={52} />
          <Texto a="Fallas de herramientas" b={pendientes ? <span className="nv-inv-mal">{pendientes === 1 ? '1 pendiente' : `${pendientes} pendientes`}</span> : 'Reportar una falla'} />
          <Icono n="sigue" t={18} color="#8a8a8a" />
        </button>
        <Falla>{datos ? '' : error}</Falla>
        {!datos && !error && <Cargando filas={4} />}
        {datos && GRUPOS.map(([grupo, titulo]) => (
          <section key={grupo}>
            <h2 className="nv-h3">{titulo}</h2>
            <div className="nv-invs">{articulos.filter((a) => a.grupo === grupo).map((a) => tarjeta(a, 'uso'))}</div>
          </section>
        ))}
        {venta.length > 0 && (
          <section>
            <h2 className="nv-h3">Productos para venta</h2>
            <div className="nv-invs">{venta.map((a) => tarjeta(a, 'venta'))}</div>
          </section>
        )}
        {datos && <Movimientos lista={datos.movimientos} articulos={articulos} />}
      </main>
      {elegido && <HojaArticulo key={elegido.id} a={elegido} cierra={() => setAbierto('')} />}
    </div>
  )
}

// ---------- fallas de herramientas ----------
const HERRAMIENTAS: Array<[string, string]> = [
  ['clipper', 'Clipper'], ['trimmer', 'Trimmer'], ['shaver', 'Shaver'], ['tijeras', 'Tijeras'], ['porta_navajas', 'Porta navajas'],
  ['peinetas', 'Peineta'], ['cepillos', 'Cepillo'], ['atomizador', 'Atomizador'], ['secadora', 'Secadora'], ['otra', 'Otra'],
]
const MEDIDAS = ['0.5', '1', '1.5', '2', '3', '4']
export const herramientaDe = (x: Pick<Reporte, 'herramienta' | 'medida' | 'otra'>) => (
  x.herramienta === 'otra' ? x.otra || 'Otra herramienta'
    : `${HERRAMIENTAS.find(([id]) => id === x.herramienta)?.[1] || x.herramienta}${x.medida ? ` del ${x.medida}` : ''}`
)

const NuevaFalla: React.FC<{ cierra: () => void }> = ({ cierra }) => {
  const { avisa } = useNav()
  const [herramienta, setHerramienta] = useState('')
  const [medida, setMedida] = useState('')
  const [otra, setOtra] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const registroId = useRegistroId()
  const { ocupado, error, haz } = useAccion()
  const falta = !herramienta || (herramienta === 'peinetas' && !medida) || (herramienta === 'otra' && !otra.trim()) || descripcion.trim().length < 3
  const envia = () => haz(async () => {
    await reportarFalla({ herramienta, medida, otra: otra.trim(), descripcion: descripcion.trim(), registroId: registroId([herramienta, medida, otra, descripcion]) })
    refresca('fallas'); avisa('Falla reportada'); cierra()
  }, 'No se pudo enviar el reporte.')
  return (
    <Hoja titulo="Reportar falla" cierra={() => { if (!ocupado) cierra() }}>
      <div className="nv-inv-chips">{HERRAMIENTAS.map(([id, t]) => <Chip key={id} on={herramienta === id} onClick={() => setHerramienta(id)}>{t}</Chip>)}</div>
      {herramienta === 'peinetas' && (
        <>
          <p className="nv-inv-pregunta">Medida</p>
          <div className="nv-inv-chips">{MEDIDAS.map((m) => <Chip key={m} on={medida === m} onClick={() => setMedida(m)}>{m}</Chip>)}</div>
        </>
      )}
      {herramienta === 'otra' && <input value={otra} onChange={(e) => setOtra(e.target.value)} maxLength={60} aria-label="Cuál herramienta" placeholder="¿Cuál herramienta?" className="nv-campo nv-inv-otra" />}
      <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={3} maxLength={500} aria-label="Descripción de la falla" placeholder="¿Qué falla presenta?" className="nv-campo nv-area" />
      <Falla>{error}</Falla>
      <Boton ocupado={ocupado} disabled={falta} onClick={() => { void envia() }}>Enviar reporte</Boton>
    </Hoja>
  )
}

export const Fallas: React.FC = () => {
  const admin = esAdmin()
  const { currentDate } = usePos()
  const { avisa } = useNav()
  const { datos, error } = useFallas(true)
  const [nueva, setNueva] = useState(false)
  const [resuelve, setResuelve] = useState<Reporte | null>(null)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Fallas" />
      <main className="nv-aire">
        <Falla>{datos ? '' : error}</Falla>
        {!datos && !error && <Cargando filas={3} />}
        {datos && !datos.length && <Vacio titulo="Sin fallas reportadas">Cuando una herramienta falle, repórtela aquí.</Vacio>}
        <div className="nv-inv-fallas-l">
          {(datos || []).map((x) => (
            <article key={x.id} className={`nv-inv-falla ${x.resuelta ? 'nv-inv-vieja' : ''}`}>
              <header><h2>{herramientaDe(x)}</h2><Rotulo tono={x.resuelta ? 'verde' : 'ambar'}>{x.resuelta ? 'Resuelta' : 'Pendiente'}</Rotulo></header>
              <p>{x.descripcion}</p>
              <small>Reportó: {quienes(x.hechoPor).toLowerCase()}<br />{momento(x.creado, currentDate)}</small>
              {admin && !x.resuelta && <Boton tipo="gris" onClick={() => setResuelve(x)}>Marcar resuelta</Boton>}
            </article>
          ))}
        </div>
      </main>
      <footer className="nv-pie nv-inv-pie"><Boton onClick={() => setNueva(true)}>Reportar falla</Boton></footer>
      {nueva && <NuevaFalla cierra={() => setNueva(false)} />}
      {resuelve && (
        <Pregunta titulo="¿Marcar como resuelta?" sub={<>{herramientaDe(resuelve)}<br />{resuelve.descripcion}</>} si="Marcar resuelta" cierra={() => setResuelve(null)}
          hacer={async () => { await resolverFalla(resuelve.id); refresca('fallas'); avisa('Falla resuelta') }} />
      )}
    </div>
  )
}
