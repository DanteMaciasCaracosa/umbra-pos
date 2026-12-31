import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CitaAdmin } from '../types'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { cancelarCita, getCita, getCliente, markChatAppointmentAttended } from '../utils/adminApi'
import { calculateTicketTotal, getTicketBarbers } from '../utils/calculations'
import { nombreBarbero } from '../utils/equipo'
import { isNoShowDueForVisit } from '../utils/visitDeletion'
import {
  Atajo, Atajos, Barras, Boton, Cabeza, Cargando, EstadoDe, Falla, Hoja, Img, Lugar, Par, Pregunta, Redondo, Telefono, Texto, Vacio, conFolio, refresca, useAccion, imagen, useAhora, useCitas, useDatos, useNav,
} from './base'
import { Carrusel } from './carrusel'
import { Mes } from './calendario'
import { Icono } from './iconos'
import { Dias } from './tiempo'
import {
  DOS_HORAS, agruparCitas, dicho, enFila, enLista, enOrden, estadoCita, faltaPara, fechaDeCita, hora, laQueToca, larga, masDias, minutosDe, pesos, queSeHizo, renglonesDe, sillaDe, siguienteCita, SILLAS, type SillaDe, telefonoCorto, textoFase, tonoMinutos,
} from './reglas'

const nombreDe = (cita: CitaAdmin) => cita.cliente_nombre?.trim() || 'Cliente sin nombre'

/** Una cita en la silla: quién es, cómo va y el botón que toca. */
const EnSilla: React.FC<{ cita: CitaAdmin; ahora: number }> = ({ cita, ahora }) => {
  const { currentDate } = usePos()
  const { ir } = useNav()
  const e = estadoCita(cita, ahora)
  const min = minutosDe(cita, ahora)
  const ver = () => ir({ s: 'cita', id: cita.id, previa: cita })
  return (
    <>
      <div className="nv-ini-c">
        <button type="button" onClick={ver}><Nombre>{nombreDe(cita)}</Nombre><span>Cita de las {hora(cita.inicio)}</span></button>
        {cita.cliente_telefono && (
          <Redondo i="chat" t={26} e={`Abrir chat con ${nombreDe(cita)}`} className="nv-r52" onClick={() => ir({ s: 'chat', telefono: cita.cliente_telefono!, nombre: nombreDe(cita) })} />
        )}
      </div>
      <Silla n={sillaDe(e, cita.confirmacion, min)} />
      <Barras minutos={e === 'servicio' ? min : e === 'proxima' || e === 'falta' ? 0 : 60} />
      <div className="nv-fase">
        <p>
          <span>{e === 'servicio' ? textoFase(min) : e === 'proxima' ? faltaPara(cita.inicio, ahora) : cita.visit_ticket ? queSeHizo(cita.visit_ticket) : ''}</span>
          {e === 'servicio' ? <b className={`nv-m-${tonoMinutos(min)}`}>{min} min</b> : <EstadoDe cita={cita} ahora={ahora} />}
        </p>
        {e === 'servicio' || e === 'sin-registrar'
          ? <Boton onClick={() => ir({ s: 'ticket', fecha: currentDate, cita })}>Registrar visita</Boton>
          : <Boton tipo="gris" onClick={ver}>Ver cita</Boton>}
      </div>
    </>
  )
}

const FIN = 'fin'
/** Cuánto se queda en la cita a la que se deslizó antes de volver a la que toca. */
const REGRESA_MS = 90_000
export const Inicio: React.FC = () => {
  const { currentDate } = usePos()
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useCitas(currentDate)
  const [vista, setVista] = useState<{ clave: string; estado: string } | null>(null)
  useEffect(adelantaSillas, [])
  const fila = useMemo(() => enFila(datos || []), [datos])
  const toca = laQueToca(fila, ahora)
  const sigue = siguienteCita(fila, ahora)
  const pendiente = (clave: string) => { const x = fila.find((y) => String(y.id) === clave); return x ? (['asistio', 'falta'].includes(estadoCita(x, ahora)) ? 'cerrada' : 'abierta') : '' }
  // Sin citas por atender, el día termina con la silla libre.
  const claves = [...fila.map((x) => String(x.id)), ...(toca ? [] : [FIN])]
  const debida = toca ? String(toca.id) : FIN
  // Lo que se eligió con el dedo vale hasta que esa visita se registra; entonces sigue la que toca.
  const actual = vista && claves.includes(vista.clave) && pendiente(vista.clave) === vista.estado ? vista.clave : debida
  useEffect(() => {
    if (!vista) return
    const t = window.setTimeout(() => setVista(null), REGRESA_MS)
    const alVolver = () => { if (document.visibilityState === 'visible') setVista(null) }
    document.addEventListener('visibilitychange', alVolver)
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [vista])
  return (
    <div className="nv-pan nv-inicio">
      <main>
        {datos ? (
          <Carrusel nombre="Citas de hoy" anterior="Cita anterior" siguiente="Cita siguiente" claves={claves} actual={actual} elige={(x) => setVista(x === debida ? null : { clave: x, estado: pendiente(x) })}>
            {claves.map((k, n) => (k === FIN ? (
              <React.Fragment key={k}><div className="nv-ini-c"><div><h1>Silla disponible</h1><span>No hay más citas por hoy</span></div></div><Silla /></React.Fragment>
            ) : <EnSilla key={k} cita={fila[n]} ahora={ahora} />))}
          </Carrusel>
        ) : (
          <section>
            {error ? <><div className="nv-ini-c"><div><h1>Silla disponible</h1><span>No se pudieron cargar las citas</span></div></div><Silla /><Falla>{error}</Falla></> : <Cargando filas={2} />}
          </section>
        )}
        <div className="nv-dos">
          <button type="button" className="nv-ficha" onClick={() => ir({ s: 'citas' })}>
            <Img n="agenda" l={44} /><Texto a="Citas de hoy" b={sigue ? `Siguiente, ${hora(sigue.inicio)}` : 'Sin más citas'} />
          </button>
          <button type="button" className="nv-ficha" onClick={() => ir({ s: 'ticket', fecha: currentDate })}>
            <Img n="ticket" l={44} /><Texto a="Nuevo ticket" b="Cliente sin cita" />
          </button>
        </div>
      </main>
    </div>
  )
}
const LETRA_MINIMA = 22
/** El nombre se ajusta al renglón, así la silla mide siempre lo mismo; solo los muy largos ocupan dos, con letra más chica. */
const Nombre: React.FC<{ children: string }> = ({ children }) => {
  const h1 = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const e = h1.current
    if (!e) return
    const mide = () => {
      e.style.fontSize = ''
      e.classList.remove('nv-dos-r')
      if (e.scrollWidth <= e.clientWidth) return
      const cabe = Math.floor((parseFloat(getComputedStyle(e).fontSize) * e.clientWidth) / (e.scrollWidth + 1) * 2) / 2
      e.style.fontSize = `${Math.max(LETRA_MINIMA, cabe)}px`
      e.classList.toggle('nv-dos-r', cabe < LETRA_MINIMA)
    }
    mide()
    let ancho = e.clientWidth
    const o = new ResizeObserver(() => { if (e.clientWidth !== ancho) { ancho = e.clientWidth; mide() } })
    o.observe(e.parentElement!)
    void document.fonts?.ready.then(mide)
    return () => o.disconnect()
  }, [children])
  return <h1 ref={h1}>{children}</h1>
}
/** Con un cliente en servicio hay una persona sentada; al cambiar, la silla nueva aparece sin que se mueva nada más. */
const Silla: React.FC<{ n?: SillaDe }> = ({ n = 'silla' }) => (
  <div className="nv-silla" role="img" aria-label={SILLAS[n]}><Img key={n} n={n} l={300} /></div>
)
// Se bajan desde el principio: a la hora de la cita el cliente aparece al instante.
const adelantaSillas = () => { for (const n of Object.keys(SILLAS)) new Image().src = imagen(n) }

const Lista: React.FC<{ citas: CitaAdmin[]; fecha: string; hoy: string; ahora: number }> = ({ citas, fecha, hoy, ahora }) => {
  const { ir } = useNav()
  return (
    <>
      {agruparCitas(citas, fecha, hoy, ahora).map((g) => (
        <section key={g.titulo || 'todas'}>
          {g.titulo && <h2 className="nv-h3">{g.titulo}</h2>}
          <div className={`nv-tarjeta nv-citas-l ${g.titulo === 'En servicio' ? 'nv-activa' : ''}`}>
            {g.citas.map((x) => {
              const e = estadoCita(x, ahora)
              const min = minutosDe(x, ahora)
              return (
                <button key={x.id} type="button" className="nv-renglon nv-cita" onClick={() => ir({ s: 'cita', id: x.id, previa: x })}>
                  <time>{hora(x.inicio)}</time>
                  <span className="nv-texto">
                    <b>{nombreDe(x)}</b>
                    {(e === 'servicio' || x.visit_ticket) && <small>{e === 'servicio' ? textoFase(min) : queSeHizo(x.visit_ticket!)}</small>}
                    {x.cliente_telefono && <small>{telefonoCorto(x.cliente_telefono)}</small>}
                    {x.sin_respuesta_llamadas && e === 'proxima' && <small className="nv-m-aviso">No contestó la llamada</small>}
                  </span>
                  <EstadoDe cita={x} ahora={ahora} />
                  {e === 'servicio' && <b className={`nv-min nv-m-${tonoMinutos(min)}`}>{min} min</b>}
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </>
  )
}

const cuantas = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`
/** Las citas de un día; se abre en hoy. En computadora, el mes completo queda a la vista. */
export const Citas: React.FC<{ fecha?: string }> = ({ fecha }) => {
  const { currentDate } = usePos()
  const seccion = useContext(Lugar) === 'seccion'
  const ahora = useAhora()
  const [elegido, setElegido] = useState(fecha || '')
  const dia = elegido || currentDate
  const [mes, setMes] = useState(dia.slice(0, 7))
  const { datos, error } = useCitas(dia)
  const faltas = (datos || []).filter((x) => x.status_cita === 'inasistencia').length
  const hasta = masDias(currentDate, 7)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Citas" />
      <Dias dia={dia} hoy={currentDate} elige={setElegido} hasta={hasta} />
      <main className="nv-aire nv-citas">
        {seccion && <aside className="nv-tarjeta nv-mes-t"><Mes grande mes={mes} cambiaMes={setMes} hoy={currentDate} a={dia} elige={setElegido} hasta={hasta} /></aside>}
        <div>
          <div className="nv-dia"><h2>{dia === currentDate ? 'Hoy' : larga(dia)}</h2><p>{datos?.length ? `${cuantas(datos.length, 'cita', 'citas')}${faltas ? `, ${cuantas(faltas, 'inasistencia', 'inasistencias')}` : ''}` : ''}</p></div>
          <Falla>{error}</Falla>
          {!datos ? !error && <Cargando /> : datos.length ? <Lista citas={datos} fecha={dia} hoy={currentDate} ahora={ahora} /> : <Vacio titulo="Sin citas">Ese día no tiene citas agendadas.</Vacio>}
        </div>
      </main>
    </div>
  )
}
/** En la computadora, las citas de hoy van junto a la silla. */
export const CitasDeHoy: React.FC = () => {
  const { currentDate } = usePos()
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useCitas(currentDate)
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h2>Citas de hoy</h2><Redondo i="mas" e="Nuevo ticket" onClick={() => ir({ s: 'ticket', fecha: currentDate })} /></header>
      <main className="nv-aire">
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : datos.length ? <Lista citas={datos} fecha={currentDate} hoy={currentDate} ahora={ahora} /> : <Vacio titulo="Sin citas">Las citas de hoy aparecerán aquí.</Vacio>}
      </main>
    </div>
  )
}

export const Cita: React.FC<{ id: number; previa?: CitaAdmin }> = ({ id, previa }) => {
  const { currentDate, records, correctAttendance, deleteTicket, versionCaja } = usePos()
  const { ir, avisa } = useNav()
  const { attentionForAppointment, refreshAppointments, refresh } = useChatAttention()
  const ahora = useAhora()
  const [hoja, setHoja] = useState<'' | 'falta' | 'cancelar' | 'corregir'>('')
  const { datos, error, recarga } = useDatos<CitaAdmin>(`cita:${id}`, async () => conFolio(await getCita(id)))
  const cita = datos || previa
  const tel = cita?.cliente_telefono || ''
  const { datos: perfil } = useDatos(tel ? `cliente:${tel}` : '', () => getCliente(tel), 60_000)
  const atender = useAccion()
  useEffect(() => { void recarga() }, [versionCaja, recarga])
  const fecha = cita ? fechaDeCita(cita) : currentDate
  const ticket = useMemo(() => cita?.visit_ticket || records[fecha]?.tickets.find((t) => Number(t.appointmentId) === id) || null, [cita, fecha, id, records])
  if (!cita) return <div className="nv-pan"><Cabeza titulo="" /><main className="nv-aire">{error ? <Falla>{error}</Falla> : <Cargando filas={3} />}</main></div>

  const e = estadoCita(cita, ahora)
  const inicio = Date.parse(cita.inicio)
  const nombre = nombreDe(cita)
  const min = minutosDe(cita, ahora)
  const empezo = ahora >= inicio
  const aviso = attentionForAppointment(id)
  const cambio = () => { void recarga(); refresca('citas:'); refresca('cliente:') }
  const marcarFalta = async () => {
    const marca = () => correctAttendance(id, 'inasistencia', 'El cliente no asistió. Marcado por el administrador desde la cita.')
    try { await marca() } catch (causa) {
      // El servidor publicado falla (500, sin guardar nada) cuando la visita ya tenía ticket: primero se anula el ticket y después se marca.
      if (!ticket || (causa as { status?: number })?.status !== 500) throw causa
      const r = await deleteTicket(fecha, ticket.id, isNoShowDueForVisit(cita.inicio))
      if (r.appointmentStatus !== 'inasistencia') await marca()
    }
  }
  const registrar = () => { setHoja(''); ir({ s: 'ticket', fecha, cita, ...(ticket ? { ticket } : {}) }) }
  const faltasDe = perfil?.inasistencias || 0
  const total = ticket ? calculateTicketTotal(ticket, fecha) : 0
  const atendieron = ticket ? enOrden(getTicketBarbers(ticket, fecha), (x) => x).map(nombreBarbero) : []
  const visitas = perfil ? `${cuantas(perfil.stats.finalizadas, 'visita', 'visitas')}${faltasDe ? `, ${cuantas(faltasDe, 'inasistencia', 'inasistencias')}` : ''}${perfil.estado === 'baneado' ? ', bloqueado' : ''}` : ' '
  return (
    <div className="nv-pan">
      <Cabeza titulo="Cita" />
      <main className="nv-aire">
        <section className="nv-una">
          <header><h2>{nombre}</h2><EstadoDe cita={cita} ahora={ahora} /></header>
          <p>{visitas}</p>
          <Telefono t={tel} />
          {e === 'proxima' && cita.sin_respuesta_llamadas && <span className="nv-rotulo nv-r-ambar">No contestó la llamada</span>}
          <dl className="nv-cuando">
            <div><dt>{fecha === currentDate ? 'Hoy' : 'Día'}</dt><dd>{larga(fecha)}</dd></div>
            <div><dt>Hora</dt><dd>{hora(cita.inicio)}</dd></div>
          </dl>
          {e === 'proxima' && fecha === currentDate && <p className="nv-una-f">{faltaPara(cita.inicio, ahora)}</p>}
          {e === 'servicio' && <div className="nv-una-s"><Barras minutos={min} /><p><span>{textoFase(min)}</span><b className={`nv-m-${tonoMinutos(min)}`}>{min} min</b></p></div>}
        </section>
        {tel && (
          <Atajos>
            <Atajo i="telefono" t="Llamar" tel={tel} />
            <Atajo i="chat" t="Chat" onClick={() => ir({ s: 'chat', telefono: tel, nombre })} />
            <Atajo i="persona" t="Perfil" onClick={() => ir({ s: 'cliente', telefono: tel, nombre })} />
          </Atajos>
        )}
        <Falla>{error || atender.error}</Falla>
        {aviso && (
          <div className="nv-atencion">
            <Icono n="asesor" color="#8f6a1f" /><span>{aviso.label}</span>
            <button type="button" disabled={atender.ocupado} onClick={() => { void atender.haz(async () => { await markChatAppointmentAttended(id); refreshAppointments(); refresh(); refresca('chats') }).then((bien) => { if (bien) avisa('Marcado como atendido') }) }}>Atendido</button>
          </div>
        )}
        {ticket && (
          <section className="nv-tarjeta nv-visita">
            <h2>Visita</h2>
            {renglonesDe(ticket, fecha).map(([t, monto]) => <Par key={t} a={t} b={pesos(monto)} />)}
            <Par fuerte a="Total" b={pesos(total)} />
            {ticket.items.length > 0 && <p>{atendieron.length > 1 ? 'Atendieron' : 'Atendió'} {enLista(atendieron)}</p>}
            {ticket.notes && <p>{ticket.notes}</p>}
          </section>
        )}
        <div className="nv-acciones">
          {empezo && ['pendiente', 'finalizada'].includes(cita.status_cita) && <Accion i="falta" onClick={() => setHoja('falta')}><Texto a="Marcar inasistencia" /></Accion>}
          {cita.status_cita === 'pendiente' && ahora < inicio + DOS_HORAS && <Accion i="cancelar" rojo onClick={() => setHoja('cancelar')}><Texto a="Cancelar cita" /></Accion>}
        </div>
      </main>
      <footer className="nv-pie">
        {e === 'falta' ? <Boton onClick={() => setHoja('corregir')}>Corregir inasistencia</Boton>
          : ticket ? <Boton tipo="gris" onClick={registrar}>Editar visita</Boton>
            : e === 'cancelada' ? null
              : empezo ? <Boton onClick={registrar}>Registrar visita</Boton>
                : <><Boton disabled>Registrar visita</Boton><p>Disponible a partir de las {hora(cita.inicio)}{fecha === currentDate ? '' : `, ${dicho(fecha, currentDate).toLowerCase()}`}</p></>}
      </footer>
      {hoja === 'corregir' && (
        <CorregirFalta nombre={nombre} cierra={() => setHoja('')} registrar={registrar} quitar={async () => {
          await correctAttendance(id, 'finalizada', 'El cliente sí asistió. Corregido por el administrador desde la cita.')
          cambio()
          avisa('Inasistencia corregida')
        }} />
      )}
      {hoja === 'falta' && (
        <Pregunta titulo="¿Marcar inasistencia?" si="Marcar inasistencia" cierra={() => setHoja('')}
          sub={ticket ? `El ticket de ${pesos(total)} se anulará y ${nombre} recibirá un aviso por WhatsApp. Podrá corregirlo después.` : `${nombre} recibirá un aviso por WhatsApp y quedará en su historial. Podrá corregirla después.`}
          hacer={async () => { await marcarFalta(); cambio(); avisa('Inasistencia registrada') }} />
      )}
      {hoja === 'cancelar' && (
        <Pregunta titulo="¿Cancelar la cita?" si="Cancelar cita" rojo cierra={() => setHoja('')} sub={`La cita de ${nombre} se cancelará y el horario quedará libre.`}
          hacer={async () => { await cancelarCita(id); cambio(); avisa('Cita cancelada') }} />
      )}
    </div>
  )
}
const Accion: React.FC<{ i: Parameters<typeof Icono>[0]['n']; rojo?: boolean; onClick: () => void; children: React.ReactNode }> = ({ i, rojo, onClick, children }) => (
  <button type="button" onClick={onClick} className={`nv-accion ${rojo ? 'nv-m-mal' : ''}`}><span className="nv-redondo"><Icono n={i} /></span>{children}<Icono n="sigue" t={16} color="#b5b5b5" /></button>
)
const CorregirFalta: React.FC<{ nombre: string; cierra: () => void; registrar: () => void; quitar: () => Promise<unknown> }> = ({ nombre, cierra, registrar, quitar }) => {
  const { ocupado, error, haz } = useAccion()
  return (
    <Hoja titulo={`¿${nombre} sí asistió?`} sub="Al registrar la visita se quita la inasistencia y se suma al día de la cita." cierra={cierra}>
      <Falla>{error}</Falla>
      <div className="nv-pila">
        <Boton disabled={ocupado} onClick={registrar}>Sí asistió, registrar visita</Boton>
        <Boton tipo="gris" ocupado={ocupado} onClick={() => { void haz(quitar).then((bien) => { if (bien) cierra() }) }}>Solo quitar la inasistencia</Boton>
      </div>
    </Hoja>
  )
}
