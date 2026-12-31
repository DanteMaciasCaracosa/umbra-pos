import React, { useEffect, useMemo, useState } from 'react'
import type { BarberId, BotFalloDetalle, FalloEstado, RetardoBarbero } from '../types'
import { usePos } from '../context/PosContext'
import { useBotFallos } from '../context/BotFallosContext'
import {
  corregirBotFallo, corregirRetardo, descartarBotFallo, deshacerRetardo, getBotFallo, getBotFallos, previsualizarRetardo, registrarRetardo, resolverBotFalloAMano, type RetardoPreview,
} from '../utils/adminApi'
import { tienePermiso } from '../utils/adminAuth'
import { FILTRO_ESTADOS, clienteSinAtender, estadoBadge, evidenciaAutor, formatFalloFecha, haceTiempo, iaPasos, revisionAviso, type Tono } from '../utils/botFallos'
import { BARBERS, calculateDailyEarnings } from '../utils/calculations'
import { getCleaningRotationWeeks } from '../utils/cleaningRotation.js'
import {
  Boton, Cabeza, Cargando, Chip, Falla, Fila, Hoja, Img, Par, Pregunta, Redondo, Rotulo, Texto, Vacio, refresca, useAccion, useAhora, useDatos, useNav,
} from './base'
import { Icono } from './iconos'
import { dicho, enLista, horaTexto, larga, mayuscula, pesos } from './reglas'

const EQUIPO = ['Ángel', 'David', 'Sebastián'].filter((x) => (BARBERS as string[]).includes(x)) as BarberId[]
const ahoraMexico = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())
const mueve = (hhmm: string, n: number) => { const [h, m] = hhmm.split(':').map(Number); const t = Math.max(0, Math.min(1439, h * 60 + m + n)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }

const Retardo: React.FC<{ previo?: RetardoBarbero; cierra: () => void }> = ({ previo, cierra }) => {
  const { refrescarCaja } = usePos()
  const { avisa } = useNav()
  const [quien, setQuien] = useState<BarberId | ''>(previo?.barberId || '')
  // En la mañana propone la hora actual; más tarde no, porque el descuento saldría enorme por un descuido.
  const [llego, setLlego] = useState(() => previo?.arrivalTime || (ahoraMexico() <= '10:30' ? ahoraMexico() : '09:10'))
  const [vista, setVista] = useState<RetardoPreview | null>(null)
  const [nota, setNota] = useState('')
  const { ocupado, error, haz, setError } = useAccion()
  useEffect(() => {
    setVista(null); setNota('')
    if (!quien || !llego) return
    let vigente = true
    const t = window.setTimeout(() => {
      previsualizarRetardo(quien, llego, previo?.attendanceDate, previo?.id).then((x) => {
        if (!vigente) return
        setError('')
        if (x.alreadyRegistered) setNota(`Ya hay un retardo de ${quien} registrado hoy.`)
        else if (!x.eligible) setNota(x.message)
        else setVista(x)
      }).catch((e: unknown) => { if (vigente) setNota(e instanceof globalThis.Error ? e.message : 'No se pudo calcular el descuento.') })
    }, 300)
    return () => { vigente = false; window.clearTimeout(t) }
  }, [quien, llego, previo?.attendanceDate, previo?.id, setError])
  return (
    <Hoja titulo={previo ? 'Corregir retardo' : 'Registrar retardo'} cierra={cierra}>
      {previo ? <p className="nv-hoja-s">{previo.barberId}, {larga(previo.attendanceDate).toLowerCase()}</p> : (
        <div className="nv-trio">{EQUIPO.map((x) => <button key={x} type="button" aria-pressed={quien === x} onClick={() => setQuien(x)} className={quien === x ? 'nv-on' : ''}><Img n="barberos" l={54} />{x}</button>)}</div>
      )}
      <div className="nv-llego">
        <b>Hora de llegada</b>
        <Redondo i="menos" t={18} e="Un minuto antes" onClick={() => setLlego(mueve(llego, -1))} />
        <label><span>{horaTexto(llego)}</span><input type="time" value={llego} onChange={(e) => { if (e.target.value) setLlego(e.target.value) }} aria-label="Hora de llegada" /></label>
        <Redondo i="mas" t={18} e="Un minuto después" onClick={() => setLlego(mueve(llego, 1))} />
      </div>
      <p className="nv-llego-d" aria-live="polite">{vista ? <>Descuento de <b>{pesos(vista.deductionAmount)}</b> por {vista.lateMinutes} min</> : nota || (quien ? 'Calculando…' : 'Elija al barbero')}</p>
      <Falla>{error}</Falla>
      <Boton ocupado={ocupado} disabled={!vista} onClick={() => {
        void haz(async () => {
          if (previo) await corregirRetardo(previo.id, llego)
          else await registrarRetardo(quien as BarberId, llego)
          await refrescarCaja().catch(() => undefined)
          avisa(previo ? 'Retardo corregido' : `Retardo de ${quien} registrado`)
        }, 'No se pudo guardar el retardo.').then((bien) => { if (bien) cierra() })
      }}>Guardar retardo</Boton>
    </Hoja>
  )
}

export const Barberos: React.FC = () => {
  const { records, retardos, currentDate, refrescarCaja } = usePos()
  const { avisa } = useNav()
  const [hoja, setHoja] = useState<'' | 'nuevo' | 'limpieza'>('')
  const [elegido, setElegido] = useState<RetardoBarbero | null>(null)
  const [modo, setModo] = useState<'' | 'editar' | 'anular'>('')
  const [todos, setTodos] = useState(false)
  const lista = retardos || []
  const hoy = lista.filter((x) => x.attendanceDate === currentDate && !x.voidedAt)
  const pagos = calculateDailyEarnings(records[currentDate]?.tickets || [], currentDate, hoy)
  const turnos = useMemo(() => getCleaningRotationWeeks(currentDate, 4).flatMap((s) => [
    { fecha: s.mondayDate, quienes: s.monday }, { fecha: s.thursdayDate, quienes: [s.thursday] },
  ]).filter((x) => x.fecha >= currentDate), [currentDate])
  const cierra = () => { setElegido(null); setModo('') }
  return (
    <div className="nv-pan">
      <Cabeza titulo="Barberos" />
      <main className="nv-aire">
        <div className="nv-tarjeta">
          {EQUIPO.map((x) => {
            const r = hoy.find((y) => y.barberId === x)
            return <Fila key={x} clase="nv-alta"><Img n="barberos" l={56} /><Texto a={x} b={r ? <span className="nv-m-mal">Llegó a las {horaTexto(r.arrivalTime)}</span> : 'Sin retardo hoy'} clase="nv-texto-g" /><b>{pesos(pagos[x]?.netEarnings || 0)}</b></Fila>
          })}
        </div>
        <h2 className="nv-h3">Limpieza</h2>
        <div className="nv-tarjeta">
          {turnos.slice(0, 2).map((x) => <Fila key={x.fecha} onClick={() => setHoja('limpieza')}><Img n="limpieza" l={44} /><Texto a={`${x.fecha === currentDate ? 'Hoy' : larga(x.fecha)}, ${enLista(x.quienes.map((q) => q.barber))}`} b={x.quienes.flatMap((q) => q.tasks).map((t) => t.replace(/\.$/, '')).join('. ')} clase="nv-dosl" /></Fila>)}
        </div>
        <h2 className="nv-h3">Retardos</h2>
        {!lista.length ? <p className="nv-esp-s">{retardos ? 'Sin retardos registrados.' : 'No se pudieron cargar los retardos.'}</p> : (
          <>
            <div className="nv-tarjeta">
              {lista.slice(0, todos ? undefined : 5).map((x) => (
                <Fila key={x.id} onClick={() => setElegido(x)} clase={x.voidedAt ? 'nv-anulado' : ''}>
                  <Texto a={x.barberId} b={`${dicho(x.attendanceDate, currentDate)}, llegó a las ${horaTexto(x.arrivalTime)}${x.voidedAt ? ', anulado' : ''}`} /><b>{pesos(-x.deductionAmount)}</b>
                </Fila>
              ))}
            </div>
            {lista.length > 5 && !todos && <Boton tipo="texto" onClick={() => setTodos(true)}>Ver todos</Boton>}
          </>
        )}
      </main>
      <footer className="nv-pie"><Boton onClick={() => setHoja('nuevo')}>Registrar retardo</Boton></footer>
      {hoja === 'nuevo' && <Retardo cierra={() => setHoja('')} />}
      {hoja === 'limpieza' && (
        <Hoja titulo="Limpieza" cierra={() => setHoja('')}>
          <div className="nv-largo">
            {turnos.map((x) => <section key={x.fecha}><h3>{x.fecha === currentDate ? 'Hoy' : larga(x.fecha)}</h3>{x.quienes.map((q) => <p key={q.barber}><b>{q.barber}</b><span>{q.tasks.join(' ')}</span></p>)}</section>)}
          </div>
        </Hoja>
      )}
      {elegido && !modo && (
        <Hoja titulo={elegido.barberId} sub={`${larga(elegido.attendanceDate)}, llegó a las ${horaTexto(elegido.arrivalTime)}`} cierra={cierra}>
          <div className="nv-tarjeta nv-abajo">
            <Par a="Descuento" b={pesos(-elegido.deductionAmount)} /><Par a="Registró" b={mayuscula(elegido.registeredBy === 'admin' ? 'administrador' : 'gerente')} />
            {(elegido.editHistory || []).map((x, i) => <Par key={i} a="Antes" b={`${horaTexto(x.previous.arrivalTime)}, ${pesos(-x.previous.deductionAmount)}`} />)}
          </div>
          {elegido.voidedAt ? <p className="nv-hoja-s">Este retardo está anulado.</p> : <div className="nv-pila"><Boton onClick={() => setModo('editar')}>Corregir la hora</Boton><Boton tipo="texto-rojo" onClick={() => setModo('anular')}>Anular retardo</Boton></div>}
        </Hoja>
      )}
      {elegido && modo === 'editar' && <Retardo previo={elegido} cierra={cierra} />}
      {elegido && modo === 'anular' && (
        <Pregunta titulo="¿Anular el retardo?" sub={`${elegido.barberId} recupera ${pesos(elegido.deductionAmount)} en su pago de ese día.`} si="Anular retardo" rojo cierra={cierra}
          hacer={async () => { await deshacerRetardo(elegido.id); await refrescarCaja().catch(() => undefined); avisa('Retardo anulado') }} />
      )}
    </div>
  )
}

const TONO: Record<Tono, string> = { rojo: 'rojo', ambar: 'ambar', verde: 'verde', gris: 'gris', oscuro: 'gris' }
export const Asistente: React.FC = () => {
  const { summary } = useBotFallos()
  const { ir } = useNav()
  const ahora = useAhora(60_000)
  const [estado, setEstado] = useState<FalloEstado | ''>('')
  const [cuantos, setCuantos] = useState(50)
  const { datos, error } = useDatos(`fallas:${estado}:${cuantos}`, async () => {
    let items: Awaited<ReturnType<typeof getBotFallos>>['items'] = []
    let hay = true
    while (hay && items.length < cuantos) {
      const r = await getBotFallos({ estado, offset: items.length })
      items = items.concat(r.items)
      hay = r.hasMore && r.items.length > 0
    }
    return { items, hay }
  }, 15_000)
  const aviso = revisionAviso(summary?.revision, ahora)
  const abiertas = (summary?.nuevos || 0) + (summary?.enCorreccion || 0)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Asistente" />
      <main className="nv-aire">
        <section className="nv-robot">
          <Img n="asistente" l={104} />
          <h2>{!summary ? 'Consultando' : aviso ? 'Sin revisión reciente' : abiertas ? (abiertas === 1 ? '1 falla por revisar' : `${abiertas} fallas por revisar`) : 'En orden'}</h2>
          <p>{aviso || (summary?.revision.ultimaCorrida ? `Última revisión ${haceTiempo(summary.revision.ultimaCorrida, ahora)}, ${summary.revision.conversaciones} conversaciones` : ' ')}</p>
        </section>
        <div className="nv-chips nv-chips-m">{FILTRO_ESTADOS.map((x) => <Chip key={x.id} on={estado === x.id} onClick={() => { setEstado(x.id); setCuantos(50) }}>{x.label}</Chip>)}</div>
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : datos.items.length ? (
          <div className="nv-tarjeta">
            {datos.items.map((x) => { const b = estadoBadge(x); return <Fila key={x.id} onClick={() => ir({ s: 'falla', id: x.id })}><Texto a={x.tipo || 'Falla del asistente'} b={<>{x.clienteNombre || 'Cliente'}, {haceTiempo(x.ocurrioEn, ahora)}{clienteSinAtender(x) && <span className="nv-m-mal nv-bloque">Cliente sin atender</span>}</>} clase="nv-suelto" /><Rotulo tono={TONO[b.tono]}>{b.label}</Rotulo></Fila> })}
          </div>
        ) : <Vacio titulo="Sin fallas" />}
        {datos?.hay && <Boton tipo="texto" onClick={() => setCuantos(cuantos + 50)}>Ver más</Boton>}
      </main>
    </div>
  )
}

export const FallaBot: React.FC<{ id: string }> = ({ id }) => {
  const { ir, avisa } = useNav()
  const { refresh } = useBotFallos()
  const { datos: x, error, poner } = useDatos<BotFalloDetalle>(`falla:${id}`, async () => (await getBotFallo(id)).caso, 5_000)
  const [hoja, setHoja] = useState<'' | 'corregir' | 'descartar' | 'resolver'>('')
  const [nota, setNota] = useState('')
  const decide = async (accion: () => Promise<{ caso: BotFalloDetalle }>, texto: string) => { poner((await accion()).caso); refresca('fallas:'); refresh(); avisa(texto) }
  if (!x) return <div className="nv-pan"><Cabeza titulo="Falla" /><main className="nv-aire">{error ? <Falla>{error}</Falla> : <Cargando />}</main></div>
  const b = estadoBadge(x)
  const pasos = iaPasos(x)
  const puede = tienePermiso('bot-fallos:gestionar') && x.acciones.corregir
  const abre = (h: typeof hoja) => { setNota(''); setHoja(h) }
  return (
    <div className="nv-pan">
      <Cabeza titulo="Falla">{x.clienteTelefono && <Redondo i="chat" t={22} e="Abrir chat del cliente" onClick={() => ir({ s: 'chat', telefono: x.clienteTelefono, nombre: x.clienteNombre })} />}</Cabeza>
      <main className="nv-aire">
        <section className="nv-falla">
          <Rotulo tono={TONO[b.tono]}>{b.label}</Rotulo><h2>{x.tipo || 'Falla del asistente'}</h2><p>{x.clienteNombre || 'Cliente'}, {formatFalloFecha(x.ocurrioEn)}</p>
          {clienteSinAtender(x) && <p className="nv-m-mal">Cliente sin atender</p>}
        </section>
        <Falla>{error}</Falla>
        {pasos.length > 0 && <div className="nv-tarjeta nv-abajo">{pasos.map((p) => <Par key={p.id} a={p.label} b={{ hecho: <Icono n="listo" color="#15803d" />, actual: 'En curso', pendiente: '', fallo: <span className="nv-m-mal">Falló</span> }[p.estado]} />)}{x.ia.mensaje && <p className="nv-parrafo">{x.ia.mensaje}</p>}</div>}
        {([['Resumen', x.resumen], ['Qué pidió el cliente', x.pidioCliente], ['Qué hizo el asistente', x.hizoBot], ['Por qué pasó', x.causaProbable], ['Qué se propone corregir', x.arregloPropuesto], ['Nota', x.nota || '']] as const).filter(([, t]) => t).map(([t, c]) => <section key={t}><h2 className="nv-h3">{t}</h2><p className="nv-suelta">{c}</p></section>)}
        {x.evidencia.length > 0 && <><h2 className="nv-h3">Conversación</h2><div className="nv-evid">{x.evidencia.map((m) => <div key={`${m.id}-${m.hora || ''}`} className={m.de === 'cliente' ? '' : 'nv-yo'}><small>{evidenciaAutor(m.de)}</small><p>{m.texto}</p></div>)}</div></>}
        {x.ia.commitUrl && <a className="nv-enlace" href={x.ia.commitUrl} target="_blank" rel="noopener noreferrer">Ver el cambio <Icono n="externo" t={16} /></a>}
      </main>
      {puede && <footer className="nv-pie"><Boton onClick={() => abre('corregir')}>{x.acciones.reintento ? 'Reintentar corrección' : 'Corregir'}</Boton><div className="nv-dosb"><Boton tipo="gris" onClick={() => abre('resolver')}>Ya se resolvió</Boton><Boton tipo="gris" onClick={() => abre('descartar')}>Descartar</Boton></div></footer>}
      {hoja === 'corregir' && <Pregunta titulo="¿Corregir y publicar?" sub="La IA corregirá el asistente y, si todas las pruebas pasan, lo subirá a producción." si="Corregir" cierra={() => setHoja('')} hacer={() => decide(() => corregirBotFallo(id), 'Corrección enviada')} />}
      {(hoja === 'descartar' || hoja === 'resolver') && (
        <Pregunta titulo={hoja === 'descartar' ? '¿Descartar la falla?' : '¿Ya se resolvió?'} sub="Puede dejar una nota; no es obligatoria." si={hoja === 'descartar' ? 'Descartar' : 'Marcar como resuelta'} cierra={() => setHoja('')}
          hacer={() => decide(() => (hoja === 'descartar' ? descartarBotFallo(id, nota) : resolverBotFalloAMano(id, nota)), hoja === 'descartar' ? 'Falla descartada' : 'Falla resuelta')}>
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={500} aria-label="Nota" placeholder="Nota" className="nv-campo nv-area nv-abajo" />
        </Pregunta>
      )}
    </div>
  )
}
