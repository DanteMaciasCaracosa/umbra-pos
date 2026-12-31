import React, { useContext, useEffect, useMemo, useState } from 'react'
import type { CitaAdmin } from '../types'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { cancelarCita, getCita, getCliente, markChatAppointmentAttended } from '../utils/adminApi'
import { calculateTicketTotal, getTicketBarbers } from '../utils/calculations'
import { nombreBarbero } from '../utils/equipo'
import { isNoShowDueForVisit } from '../utils/visitDeletion'
import {
  Atajo, Atajos, Barras, Boton, Cabeza, Cargando, EstadoDe, Falla, Hoja, Img, Lugar, Par, Pregunta, Telefono, Texto, Vacio, conFolio, refresca, useAccion, useAhora, useCitas, useDatos, useNav, useTurno,
} from './base'
import { Mes } from './calendario'
import { Icono } from './iconos'
import { Dias } from './tiempo'
import {
  DOS_HORAS, agruparCitas, dicho, enInicio, enLista, enOrden, estadoCita, faltaPara, fechaDeCita, hora, larga, masDias, minutosDe, pesos, queSeHizo, renglonesDe, sillaDe, SILLAS, telefonoCorto, textoFase, tonoMinutos,
} from './reglas'

const nombreDe = (cita: CitaAdmin) => cita.cliente_nombre?.trim() || 'Cliente sin nombre'

/** Una cita del inicio: a la izquierda la silla en 3D, que dice cómo va. */
const EnLaLista: React.FC<{ cita: CitaAdmin; ahora: number }> = ({ cita, ahora }) => {
  const { ir } = useNav()
  const turno = useTurno()
  const e = estadoCita(cita, ahora)
  const min = minutosDe(cita, ahora)
  const silla = sillaDe(e, cita.confirmacion, min)
  const detalle = e === 'servicio' ? textoFase(min, turno) : e === 'proxima' ? faltaPara(cita.inicio, ahora) : cita.visit_ticket ? queSeHizo(cita.visit_ticket) : ''
  return (
    <button type="button" className="nv-renglon nv-cita nv-turno" onClick={() => ir({ s: 'cita', id: cita.id, previa: cita })}>
      <span className="nv-turno-s" role="img" aria-label={SILLAS[silla]}><Img n={silla} l={84} /></span>
      <span className="nv-texto">
        <b>{nombreDe(cita)}</b>
        <small>{hora(cita.inicio)}</small>
        {detalle && <small>{detalle}</small>}
        {cita.sin_respuesta_llamadas && e === 'proxima' && <small className="nv-m-aviso">No contestó la llamada</small>}
      </span>
      {e === 'servicio' ? <b className={`nv-min nv-m-${tonoMinutos(min)}`}>{min} min</b> : <EstadoDe cita={cita} ahora={ahora} />}
    </button>
  )
}
/** El inicio es una sola lista: las citas de hoy, en el orden en que se van a registrar. */
export const Inicio: React.FC = () => {
  const { currentDate } = usePos()
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useCitas(currentDate)
  const { recientes, demas } = enInicio(datos || [], ahora)
  const tarjeta = (citas: CitaAdmin[]) => <div className="nv-tarjeta nv-citas-l">{citas.map((x) => <EnLaLista key={x.id} cita={x} ahora={ahora} />)}</div>
  return (
    <div className="nv-pan nv-inicio">
      <header className="nv-titulo"><h1>Citas de hoy</h1><Boton className="nv-nuevo" onClick={() => ir({ s: 'ticket', fecha: currentDate })}>Nuevo ticket</Boton></header>
      <main className="nv-con-nav">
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

const Lista: React.FC<{ citas: CitaAdmin[]; fecha: string; hoy: string; ahora: number }> = ({ citas, fecha, hoy, ahora }) => {
  const { ir } = useNav()
  const turno = useTurno()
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
                    {(e === 'servicio' || x.visit_ticket) && <small>{e === 'servicio' ? textoFase(min, turno) : queSeHizo(x.visit_ticket!)}</small>}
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
export const Cita: React.FC<{ id: number; previa?: CitaAdmin }> = ({ id, previa }) => {
  const { currentDate, records, correctAttendance, deleteTicket, versionCaja } = usePos()
  const { ir, avisa } = useNav()
  const { attentionForAppointment, refreshAppointments, refresh } = useChatAttention()
  const ahora = useAhora()
  const [hoja, setHoja] = useState<'' | 'falta' | 'cancelar' | 'corregir'>('')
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
          {sentado && <div className="nv-grande" role="img" aria-label={SILLAS[silla]}><Img n={silla} l={360} /></div>}
          {e === 'servicio' && <div className="nv-una-s"><Barras minutos={min} /><p><span>{textoFase(min, turno)}</span><b className={`nv-m-${tonoMinutos(min)}`}>{min} min</b></p></div>}
          <p>{visitas}</p>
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
