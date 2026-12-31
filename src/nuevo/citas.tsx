import React, { useEffect, useMemo, useState } from 'react'
import type { CitaAdmin } from '../types'
import { usePos } from '../context/PosContext'
import { useChatAttention } from '../context/ChatAttentionContext'
import { cancelarCita, getCita, getCliente, markChatAppointmentAttended } from '../utils/adminApi'
import { calculateTicketTotal, getTicketBarbers } from '../utils/calculations'
import { isNoShowDueForVisit } from '../utils/visitDeletion'
import {
  Barras, Boton, Cabeza, Cargando, EstadoDe, Falla, Fila, Hoja, Img, Par, Pregunta, Redondo, Telefono, Texto, Vacio, conFolio, refresca, useAccion, useAhora, useCitas, useDatos, useNav,
} from './base'
import { Mes } from './calendario'
import { Icono } from './iconos'
import LOGO from './img/logo.webp'
import {
  DOS_HORAS, agruparCitas, dicho, enLista, enOrden, enSilla, estadoCita, faltaPara, fechaDeCita, hora, larga, masDias, minutosDe, pesos, queSeHizo, siguienteCita, telefonoCorto, textoFase, tonoMinutos,
} from './reglas'

const nombreDe = (cita: CitaAdmin) => cita.cliente_nombre?.trim() || 'Cliente sin nombre'

export const Inicio: React.FC = () => {
  const { currentDate } = usePos()
  const { ir, aPestana, pc } = useNav()
  const ahora = useAhora()
  const { datos, error } = useCitas(currentDate)
  const citas = datos || []
  const actual = enSilla(citas, ahora)
  const sigue = siguienteCita(citas, ahora)
  const min = actual ? minutosDe(actual, ahora) : 0
  return (
    <div className="nv-pan nv-inicio">
      {!pc && <header className="nv-logo"><Logo /></header>}
      <main>
        <section>
          {!datos && !error ? <Cargando filas={2} /> : actual ? (
            <>
              <div className="nv-ini-c">
                <button type="button" onClick={() => ir({ s: 'cita', id: actual.id, previa: actual })}>
                  <h1>{nombreDe(actual)}</h1><span>Cita de las {hora(actual.inicio)}</span>
                </button>
                {actual.cliente_telefono && (
                  <Redondo i="chat" t={26} e={`Abrir chat con ${nombreDe(actual)}`} className="nv-r52" onClick={() => ir({ s: 'chat', telefono: actual.cliente_telefono!, nombre: nombreDe(actual) })} />
                )}
              </div>
              <div className="nv-silla" key={actual.id}><Img n="silla" l={292} /></div>
              <Barras minutos={min} />
              <p className="nv-fase"><span>{textoFase(min)}</span><b className={`nv-m-${tonoMinutos(min)}`}>{min} min</b></p>
              <Boton onClick={() => ir({ s: 'ticket', fecha: currentDate, cita: actual })}>Registrar visita</Boton>
            </>
          ) : (
            <>
              <div className="nv-ini-c"><div>
                <h1>Silla disponible</h1>
                <span>{sigue ? `${nombreDe(sigue)} llega a las ${hora(sigue.inicio)}` : datos ? 'No hay más citas por hoy' : 'No se pudieron cargar las citas'}</span>
              </div></div>
              <div className="nv-silla"><Img n="silla" l={280} /></div>
              <Falla>{datos ? '' : error}</Falla>
            </>
          )}
        </section>
        <div className="nv-dos">
          <button type="button" className="nv-ficha" onClick={() => aPestana('agenda')}>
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
export const Logo: React.FC = () => <img src={LOGO} alt="UMBRA Barbería" className="nv-logo-i" />

const Lista: React.FC<{ citas: CitaAdmin[]; fecha: string; hoy: string; ahora: number }> = ({ citas, fecha, hoy, ahora }) => {
  const { ir } = useNav()
  return (
    <>
      {agruparCitas(citas, fecha, hoy, ahora).map((g) => (
        <section key={g.titulo || 'todas'}>
          {g.titulo && <h2 className="nv-h3"><span>{g.titulo}</span><span className="nv-gris-t">{g.citas.length}</span></h2>}
          <div className="nv-tarjeta">
            {g.citas.map((x) => {
              const e = estadoCita(x, ahora)
              const min = minutosDe(x, ahora)
              const linea = e === 'servicio' ? textoFase(min) : x.visit_ticket ? queSeHizo(x.visit_ticket) : ''
              return (
                <Fila key={x.id} clase="nv-cita" onClick={() => ir({ s: 'cita', id: x.id, previa: x })}>
                  <span className="nv-hr">{hora(x.inicio)}</span>
                  <span className="nv-texto">
                    <b>{nombreDe(x)}</b>
                    {linea && <small>{linea}</small>}
                    {x.cliente_telefono && <small>{telefonoCorto(x.cliente_telefono)}</small>}
                    {x.sin_respuesta_llamadas && e === 'proxima' && <small className="nv-m-aviso">No contestó la llamada</small>}
                  </span>
                  <EstadoDe cita={x} ahora={ahora} />
                  {e === 'servicio' && <b className={`nv-min nv-m-${tonoMinutos(min)}`}>{min} min</b>}
                </Fila>
              )
            })}
          </div>
        </section>
      ))}
    </>
  )
}

export const Agenda: React.FC = () => {
  const { currentDate } = usePos()
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useCitas(currentDate)
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Citas de hoy</h1><Redondo i="calendario" e="Ver otros días" onClick={() => ir({ s: 'citas' })} /></header>
      <main className="nv-con-nav">
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : datos.length ? <Lista citas={datos} fecha={currentDate} hoy={currentDate} ahora={ahora} />
          : <Vacio titulo="Sin citas">Las citas de hoy aparecerán aquí.</Vacio>}
      </main>
    </div>
  )
}

export const Citas: React.FC<{ fecha?: string }> = ({ fecha }) => {
  const { currentDate } = usePos()
  const ahora = useAhora()
  const [dia, setDia] = useState(fecha || currentDate)
  const [mes, setMes] = useState(dia.slice(0, 7))
  const { datos, error } = useCitas(dia)
  const faltas = (datos || []).filter((x) => x.status_cita === 'inasistencia').length
  return (
    <div className="nv-pan">
      <Cabeza titulo="Citas" />
      <main className="nv-aire">
        <Mes grande mes={mes} cambiaMes={setMes} hoy={currentDate} a={dia} elige={setDia} hasta={masDias(currentDate, 7)} />
        <div className="nv-dia">
          <h2>{larga(dia)}</h2>
          <p>{!datos ? (error ? '' : 'Cargando') : datos.length ? `${datos.length} ${datos.length === 1 ? 'cita' : 'citas'}${faltas ? `, ${faltas} ${faltas === 1 ? 'inasistencia' : 'inasistencias'}` : ''}` : 'Sin citas'}</p>
        </div>
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando filas={4} /> : <Lista citas={datos} fecha={dia} hoy={currentDate} ahora={ahora} />}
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
  return (
    <div className="nv-pan">
      <Cabeza titulo="">{tel && <Redondo i="chat" t={22} e={`Abrir chat con ${nombre}`} onClick={() => ir({ s: 'chat', telefono: tel, nombre })} />}</Cabeza>
      <main className="nv-aire">
        <section className="nv-det">
          <p className="nv-det-h">{dicho(fecha, currentDate)} a las {hora(cita.inicio)}</p>
          <h2>{nombre}</h2>
          <Telefono t={tel} />
          <div className="nv-det-s">
            <div>
              {ticket && <p>{queSeHizo(ticket)}<br />{pesos(total)}</p>}
              <EstadoDe cita={cita} ahora={ahora} />
              {e === 'proxima' && <p>{fecha === currentDate ? faltaPara(cita.inicio, ahora) : 'Cita próxima'}</p>}
              {e === 'proxima' && cita.sin_respuesta_llamadas && <span className="nv-rotulo nv-r-ambar">No contestó la llamada</span>}
            </div>
            {e !== 'servicio' && <Img n={ticket?.items.length ? (ticket.items.some((x) => x.serviceId === 'corte') ? 's_corte' : `s_${ticket.items[0].serviceId}`) : ticket ? 'polvo' : 'agenda'} l={ticket ? 116 : 84} />}
          </div>
          {e === 'servicio' && <><Barras minutos={min} /><p className="nv-fase"><span>{textoFase(min)}</span><b className={`nv-m-${tonoMinutos(min)}`}>{min} min</b></p></>}
        </section>
        <Falla>{error || atender.error}</Falla>
        {aviso && (
          <div className="nv-atencion">
            <Icono n="asesor" color="#8f6a1f" /><span>{aviso.label}</span>
            <button type="button" disabled={atender.ocupado} onClick={() => { void atender.haz(async () => { await markChatAppointmentAttended(id); refreshAppointments(); refresh(); refresca('chats') }).then((bien) => { if (bien) avisa('Marcado como atendido') }) }}>Atendido</button>
          </div>
        )}
        {ticket && (
          <div className="nv-tarjeta nv-sep">
            {ticket.items.length > 0 && <Par a="Barberos" b={enLista(enOrden(getTicketBarbers(ticket, fecha), (x) => x))} />}
            {ticket.tip > 0 && <Par a="Propina" b={pesos(ticket.tip)} />}
            <Par a="Total" b={pesos(total)} />
            {ticket.notes && <Par a="Nota" b={ticket.notes} />}
          </div>
        )}
        <div className="nv-acciones">
          {tel && (
            <Accion i="persona" onClick={() => ir({ s: 'cliente', telefono: tel, nombre })}>
              <Texto a="Ver perfil del cliente" b={perfil ? `${perfil.stats.finalizadas} ${perfil.stats.finalizadas === 1 ? 'visita' : 'visitas'}${faltasDe ? `, ${faltasDe} ${faltasDe === 1 ? 'inasistencia' : 'inasistencias'}` : ''}${perfil.estado === 'baneado' ? ', bloqueado' : ''}` : ' '} />
            </Accion>
          )}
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
