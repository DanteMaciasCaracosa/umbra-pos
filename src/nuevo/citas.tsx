import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Agenda, CitaAdmin } from '../types'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { cancelarCita, getAgenda, getCita, getCliente, markChatAppointmentAttended } from '../utils/adminApi'
import { esAdmin } from '../utils/adminAuth'
import { calculateTicketTotal, getTicketBarbers } from '../utils/calculations'
import { nombreBarbero } from '../utils/equipo'
import { isNoShowDueForVisit } from '../utils/visitDeletion'
import {
  Atajo, Atajos, Barras, Boton, Buscador, Cabeza, Cargando, EstadoDe, Falla, Hoja, Img, Lugar, Par, Pregunta, Telefono, Texto, Vacio, conFolio, refresca, useAccion, useAhora, useCitas, useDatos, useNav, useTurno,
} from './base'
import { Mes } from './calendario'
import { CorregirAsistencia, HistorialAnterior } from './gerente'
import { Icono } from './iconos'
import { Dias } from './tiempo'
import {
  COLOR_CALENDARIO, DOS_HORAS, PASO_MS, SIGNIFICADOS, agendaDelDia, dicho, diaSemana, enInicio, enLista, enOrden, estadoCita, faltaPara, fechaDeCita, hora, larga, masDias, minutosDe, pesos, queSeHizo, renglonesDe, sillaDe, SILLAS, telefonoCorto, textoFase, tonoMinutos, type RenglonAgenda,
} from './reglas'

const UNA_HORA = 60 * 60_000
const nombreDe = (cita: CitaAdmin) => cita.cliente_nombre?.trim() || 'Cliente sin nombre'

/** Una cita del inicio: a la izquierda la silla en 3D, que dice cómo va. */
const EnLaLista: React.FC<{ cita: CitaAdmin; ahora: number }> = ({ cita, ahora }) => {
  const { ir } = useNav()
  const turno = useTurno()
  const e = estadoCita(cita, ahora)
  const min = minutosDe(cita, ahora)
  // Al gerente no le llegan las confirmaciones: antes de su hora ve la silla sola, sin «?».
  const admin = esAdmin()
  const { attentionForAppointment } = useChatAttention()
  const aviso = admin ? null : attentionForAppointment(cita.id)
  const silla = !admin && e === 'proxima' ? 'silla' : sillaDe(e, cita.confirmacion, min)
  const rotuloSilla = admin ? SILLAS[silla] : e === 'proxima' ? 'Por venir' : silla === 'silla_ocupada' ? 'Cliente en la silla' : SILLAS[silla]
  const detalle = e === 'servicio' ? textoFase(min, turno) : e === 'proxima' ? faltaPara(cita.inicio, ahora) : cita.visit_ticket ? queSeHizo(cita.visit_ticket) : ''
  return (
    <button type="button" className="nv-renglon nv-cita nv-turno" onClick={() => ir({ s: 'cita', id: cita.id, previa: cita })}>
      <span className="nv-turno-s" role="img" aria-label={rotuloSilla}><Img n={silla} l={84} /></span>
      <span className="nv-texto">
        <b>{nombreDe(cita)}</b>
        <small>{hora(cita.inicio)}</small>
        {detalle && <small>{detalle}</small>}
        {cita.sin_respuesta_llamadas && e === 'proxima' && <small className="nv-m-aviso">No contestó la llamada</small>}
        {aviso && <small className="nv-m-mal">{aviso.label}</small>}
      </span>
      {e === 'servicio' ? <b className={`nv-min nv-m-${tonoMinutos(min)}`}>{min} min</b> : <EstadoDe cita={cita} ahora={ahora} />}
    </button>
  )
}
/** El inicio es una sola lista: las citas de hoy, en el orden en que se van a registrar. */
export const Inicio: React.FC = () => {
  const { currentDate, records } = usePos()
  const cerrada = !esAdmin() && Boolean(records[currentDate]?.isClosed)
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useCitas(currentDate)
  const { recientes, demas } = enInicio(datos || [], ahora)
  const tarjeta = (citas: CitaAdmin[]) => <div className="nv-tarjeta nv-citas-l">{citas.map((x) => <EnLaLista key={x.id} cita={x} ahora={ahora} />)}</div>
  return (
    <div className="nv-pan nv-inicio">
      <header className="nv-titulo"><h1>Citas de hoy</h1>{!cerrada && <Boton className="nv-nuevo" onClick={() => ir({ s: 'ticket', fecha: currentDate })}>Nuevo ticket</Boton>}</header>
      <main className="nv-con-nav">
        {cerrada && <p className="nv-nota-g">La caja de hoy está cerrada. Para agregar tickets, reábrala en Registros.</p>}
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : !recientes.length && !demas.length ? <Vacio titulo="Sin citas">Las citas de hoy aparecerán aquí.</Vacio> : (
          <>
            {recientes.length > 0 && tarjeta(recientes)}
            {demas.length > 0 && (
              <section>
                {recientes.length > 0 && <h2 className="nv-h3">Demás citas</h2>}
                {tarjeta(demas)}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}

/** El día hora por hora, como en el calendario: citas con su color, horas bloqueadas y huecos libres. */
const DelDia: React.FC<{ renglones: RenglonAgenda[]; base: string; fecha: string; hoy: string; ahora: number }> = ({ renglones, base, fecha, hoy, ahora }) => {
  const { ir } = useNav()
  const turno = useTurno()
  const marca = useRef<HTMLDivElement>(null)
  const esHoy = fecha === hoy
  // Hoy se abre en la hora actual; lo de antes queda hacia arriba.
  useEffect(() => {
    const el = marca.current, caja = el?.closest('main')
    if (el && caja) caja.scrollTop += el.getBoundingClientRect().top - caja.getBoundingClientRect().top - caja.clientHeight * 0.25
  }, [fecha])
  const sigue = esHoy ? renglones.findIndex((x) => x.a > ahora) : -1
  const reloj = (ms: number) => hora(new Date(ms).toISOString())
  const color = (id: string) => ({ '--c': (id && COLOR_CALENDARIO[id]) || base }) as React.CSSProperties
  return (
    <div className="nv-agenda">
      {renglones.map((r, i) => (
        <React.Fragment key={r.tipo === 'cita' ? `c${r.cita.id}` : `${r.tipo}${r.a}${r.tipo === 'bloqueo' ? r.titulo : ''}`}>
          {i === sigue && <div ref={marca} className="nv-ahora"><span>Ahora {reloj(ahora)}</span></div>}
          <div className={`nv-h ${r.tipo === 'libre' && esHoy && r.a + PASO_MS <= ahora ? 'nv-ido' : ''}`}>
            <time>{reloj(r.a)}</time>
            {r.tipo === 'libre' ? <div className="nv-hueco">Libre</div>
              : r.tipo === 'bloqueo' ? (
                <div className="nv-bloqueo" style={color(r.colorId)}><b>{r.titulo}</b>{r.hasta - r.a > PASO_MS && <small>Hasta las {reloj(r.hasta)}</small>}</div>
              ) : (() => {
                const x = r.cita
                const e = estadoCita(x, ahora)
                const min = minutosDe(x, ahora)
                return (
                  <button type="button" data-color={r.colorId || 'base'} style={color(r.colorId)} className={`nv-cita nv-bloque ${r.colorId ? 'nv-tinte' : ''} ${e === 'servicio' ? 'nv-activa' : ''}`} onClick={() => ir({ s: 'cita', id: x.id, previa: x })}>
                    <span className="nv-texto">
                      <b>{nombreDe(x)}</b>
                      {(e === 'servicio' || x.visit_ticket) && <small>{e === 'servicio' ? textoFase(min, turno) : queSeHizo(x.visit_ticket!)}</small>}
                      {x.cliente_telefono && <small>{telefonoCorto(x.cliente_telefono)}</small>}
                      {x.sin_respuesta_llamadas && e === 'proxima' && <small className="nv-m-aviso">No contestó la llamada</small>}
                    </span>
                    <span className="nv-lado-c">
                      <EstadoDe cita={x} ahora={ahora} />
                      {e === 'servicio' && <b className={`nv-min nv-m-${tonoMinutos(min)}`}>{min} min</b>}
                    </span>
                  </button>
                )
              })()}
          </div>
        </React.Fragment>
      ))}
    </div>
  )
}

/** Qué quiere decir cada color. Al gerente no se le informan las confirmaciones. */
const Colores: React.FC<{ base: string; admin: boolean }> = ({ base, admin }) => (
  <ul className="nv-colores" aria-label="Qué significa cada color">
    {SIGNIFICADOS.filter(([id]) => admin || (id !== '5' && id !== '10')).map(([id, texto]) => (
      <li key={id || 'base'}><i style={{ background: (id && COLOR_CALENDARIO[id]) || base }} />{!id && !admin ? 'Cita' : texto}</li>
    ))}
  </ul>
)

const cuantas = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`
const sinAcentos = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** Las citas de un día; se abre en hoy. En computadora, el mes completo queda a la vista. */
export const Citas: React.FC<{ fecha?: string }> = ({ fecha }) => {
  const { currentDate } = usePos()
  const seccion = useContext(Lugar) === 'seccion'
  const ahora = useAhora()
  const [elegido, setElegido] = useState(fecha || '')
  const hasta = masDias(currentDate, 7)
  // El gerente ve de hoy a siete días adelante, y busca solo por nombre.
  const admin = esAdmin()
  const dia = elegido && (admin || (elegido >= currentDate && elegido <= hasta)) ? elegido : currentDate
  const desde = admin ? undefined : currentDate
  const [mes, setMes] = useState(dia.slice(0, 7))
  const { datos: todas, error } = useCitas(dia)
  const [texto, setTexto] = useState('')
  const datos = useMemo(() => {
    const busca = sinAcentos(texto.trim())
    return busca ? todas?.filter((x) => sinAcentos(x.cliente_nombre || '').includes(busca)) : todas
  }, [todas, texto])
  const faltas = (datos || []).filter((x) => x.status_cita === 'inasistencia').length
  const { datos: agenda, error: sinAgenda } = useDatos<Agenda>(`agenda:${dia}`, () => getAgenda(dia), 30_000)
  const busca = Boolean(texto.trim())
  // Al buscar por nombre solo salen las citas que coinciden, sin huecos.
  const renglones = useMemo(() => {
    const todos = agendaDelDia(dia, todas || [], agenda)
    if (!busca) return todos
    const ids = new Set((datos || []).map((x) => x.id))
    return todos.filter((x) => x.tipo === 'cita' && ids.has(x.cita.id))
  }, [dia, todas, datos, agenda, busca])
  const libres = renglones.filter((x) => x.tipo === 'libre' && x.a + PASO_MS > ahora).length
  const listo = Boolean(datos && (agenda || sinAgenda))
  const finDeSemana = [0, 6].includes(diaSemana(dia))
  const base = agenda?.colorBase || '#000000'
  return (
    <div className="nv-pan">
      <Cabeza titulo="Citas" />
      <Dias dia={dia} hoy={currentDate} elige={setElegido} hasta={hasta} desde={desde} {...(admin ? {} : { atras: 0 })} />
      <main className="nv-aire nv-citas">
        {seccion && <aside className="nv-tarjeta nv-mes-t"><Mes grande mes={mes} cambiaMes={setMes} hoy={currentDate} a={dia} elige={setElegido} desde={desde} hasta={hasta} /></aside>}
        <div>
          <div className="nv-dia"><h2>{dia === currentDate ? 'Hoy' : larga(dia)}</h2><p>{listo ? [datos!.length ? `${cuantas(datos!.length, 'cita', 'citas')}${faltas ? `, ${cuantas(faltas, 'inasistencia', 'inasistencias')}` : ''}` : '', libres && !busca ? cuantas(libres, 'libre', 'libres') : ''].filter(Boolean).join(' · ') : ''}</p></div>
          <Falla>{error}</Falla>
          {!admin && Boolean(todas?.length) && <Buscador valor={texto} cambia={setTexto} pista="Buscar por nombre" />}
          {!listo ? !error && <Cargando /> : renglones.length ? (
            <>
              <Colores base={base} admin={admin} />
              {!agenda?.calendario && <p className="nv-nota-g">No se pudo leer el calendario: se muestran solo las citas, sin huecos libres.</p>}
              <DelDia renglones={renglones} base={base} fecha={dia} hoy={currentDate} ahora={ahora} />
            </>
          ) : <Vacio titulo="Sin citas">{busca ? 'Ninguna cita de ese día tiene ese nombre.' : finDeSemana ? 'Sábado y domingo no se atiende.' : agenda?.calendario ? 'Ese día no queda ningún horario.' : 'Ese día no tiene citas agendadas.'}</Vacio>}
        </div>
      </main>
    </div>
  )
}
export const Cita: React.FC<{ id: number; previa?: CitaAdmin }> = ({ id, previa }) => {
  const { currentDate, records, correctAttendance, deleteTicket, versionCaja } = usePos()
  const { ir, avisa, atras } = useNav()
  const admin = esAdmin()
  const { attentionForAppointment, refreshAppointments, refresh } = useChatAttention()
  const ahora = useAhora()
  const [hoja, setHoja] = useState<'' | 'falta' | 'cancelar' | 'corregir' | 'asistencia'>('')
  const { datos, error, recarga } = useDatos<CitaAdmin>(`cita:${id}`, async () => conFolio(await getCita(id)))
  // Qué recordatorio confirmó solo viene en la lista del día, no en la cita suelta.
  const { datos: deHoy } = useCitas(currentDate)
  const turno = useTurno()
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
  // Dentro de la cita de quien está en la silla, se le ve sentado en grande; en las demás no.
  const sentado = fecha === currentDate && (e === 'servicio' || e === 'sin-registrar')
  const silla = sillaDe(e, deHoy?.find((x) => Number(x.id) === id)?.confirmacion ?? cita.confirmacion, min)
  const aviso = attentionForAppointment(id)
  const cambio = () => { void recarga(); refresca('citas:'); refresca('agenda:'); refresca('cliente:') }
  // Lo que el gerente puede hacer con una cita, con las mismas reglas de siempre.
  const cerrada = Boolean(records[fecha]?.isClosed)
  const activaHoy = ['pendiente', 'finalizada'].includes(cita.status_cita)
  const puedeRegistrar = !cita.visit_registered && activaHoy && !cerrada && empezo && ahora < inicio + DOS_HORAS
  const puedeCorregir = empezo && (activaHoy || cita.status_cita === 'inasistencia')
  const deHoyMismo = fecha === currentDate && activaHoy
  const hayChat = deHoyMismo && ahora >= inicio - UNA_HORA && ahora <= inicio + UNA_HORA
  const marcarFalta = async (motivo = 'El cliente no asistió. Marcado por el administrador desde la cita.') => {
    const marca = () => correctAttendance(id, 'inasistencia', motivo)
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
          {sentado && <div className="nv-grande" role="img" aria-label={!admin && silla === 'silla_ocupada' ? 'Cliente en la silla' : SILLAS[silla]}><Img n={silla} l={360} /></div>}
          {e === 'servicio' && <div className="nv-una-s"><Barras minutos={min} /><p><span>{textoFase(min, turno)}</span><b className={`nv-m-${tonoMinutos(min)}`}>{min} min</b></p></div>}
          {admin && <p>{visitas}</p>}
          {!admin && cita.source?.startsWith('waitlist') && <span className="nv-rotulo nv-r-gris">Lista de espera</span>}
          <Telefono t={tel} />
          {e === 'proxima' && cita.sin_respuesta_llamadas && <span className="nv-rotulo nv-r-ambar">No contestó la llamada</span>}
          <dl className="nv-cuando">
            <div><dt>{fecha === currentDate ? 'Hoy' : 'Día'}</dt><dd>{larga(fecha)}</dd></div>
            <div><dt>Hora</dt><dd>{hora(cita.inicio)}</dd></div>
          </dl>
          {e === 'proxima' && fecha === currentDate && <p className="nv-una-f">{faltaPara(cita.inicio, ahora)}</p>}
        </section>
        {tel && (
          <Atajos>
            <Atajo i="telefono" t="Llamar" tel={tel} />
            <Atajo i="chat" t="Chat" onClick={() => ir({ s: 'chat', telefono: tel, nombre })} />
            <Atajo i="persona" t="Perfil" onClick={() => ir({ s: 'cliente', telefono: tel, nombre })} />
          </Atajos>
        )}
        {!admin && (hayChat ? (
          <Atajos><Atajo i="chat" t="Chat de esta cita" onClick={() => ir({ s: 'chat', telefono: '', nombre, citaId: id })} /></Atajos>
        ) : (
          <p className="nv-nota-g">Chat no disponible. Solo se puede atender en la hora anterior y posterior a una cita activa de hoy.{deHoyMismo && <><br />Horario de atención: {hora(inicio - UNA_HORA)} a {hora(inicio + UNA_HORA)}</>}</p>
        ))}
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
        {!admin && datos && <HistorialAnterior historial={datos.historial} />}
        <div className="nv-acciones">
          {admin && empezo && activaHoy && <Accion i="falta" onClick={() => setHoja('falta')}><Texto a="Marcar inasistencia" /></Accion>}
          {!admin && puedeCorregir && <Accion i="falta" onClick={() => setHoja('asistencia')}><Texto a="Corregir asistencia" /></Accion>}
          {cita.status_cita === 'pendiente' && ahora < inicio + DOS_HORAS && <Accion i="cancelar" rojo onClick={() => setHoja('cancelar')}><Texto a="Cancelar cita" /></Accion>}
        </div>
      </main>
      <footer className="nv-pie">
        {!admin ? (ticket ? <Boton tipo="gris" onClick={registrar}>Editar visita</Boton>
          : puedeRegistrar ? <Boton onClick={registrar}>Registrar visita</Boton>
            : !cita.visit_registered && activaHoy ? <><Boton disabled>Registrar visita</Boton><p>{cerrada ? 'La caja de ese día está cerrada.' : 'El registro se habilita desde la hora de la cita y durante las siguientes 2 horas.'}</p></>
              : null)
          : e === 'falta' ? <Boton onClick={() => setHoja('corregir')}>Corregir inasistencia</Boton>
          : ticket ? <Boton tipo="gris" onClick={registrar}>Editar visita</Boton>
            : e === 'cancelada' ? null
              : empezo ? <Boton onClick={registrar}>Registrar visita</Boton>
                : <><Boton disabled>Registrar visita</Boton><p>Disponible a partir de las {hora(cita.inicio)}{fecha === currentDate ? '' : `, ${dicho(fecha, currentDate).toLowerCase()}`}</p></>}
      </footer>
      {hoja === 'asistencia' && (
        <CorregirAsistencia estado={cita.status_cita} fecha={fecha} cuando={cita.inicio} conVisita={Boolean(cita.visit_registered || ticket)} cierra={() => setHoja('')}
          registrar={(motivo) => { setHoja(''); ir({ s: 'ticket', fecha, cita, motivo }) }}
          guardar={async (a, motivo) => {
            if (a === 'inasistencia') await marcarFalta(motivo)
            else await correctAttendance(id, a, motivo)
            cambio()
            avisa(a === 'finalizada' ? 'Guardado como asistió' : 'Guardado como inasistencia')
          }} />
      )}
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
          hacer={async () => { await cancelarCita(id); cambio(); avisa('Cita cancelada'); if (!admin) atras() }} />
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
