import React, { useEffect, useState } from 'react'
import type { CitaAdmin } from '../types'
import { usePos } from '../context/PosContext'
import { ajustarInasistencias, banearCliente, desbanearCliente, getCitasCliente, getCliente, getClientes, getWaitlist, type WaitlistCliente } from '../utils/adminApi'
import { calculateTicketTotal } from '../utils/calculations'
import { getMexicoDateKey } from '../utils/formatting'
import {
  Avatar, Boton, Buscador, Cabeza, Cargando, Chip, EstadoDe, Falla, Fila, Hoja, Img, Par, Pregunta, Redondo, Rotulo, Telefono, Texto, Vacio, refresca, useAccion, useAhora, useDatos, useNav,
} from './base'
import { Icono } from './iconos'
import {
  CADA_GRUPO_MS, ORDINALES, POR_GRUPO, corta, dicho, esperando, fechaDeCita, hora, horaLibre, larga, pesos, queSeHizo, telefonoCorto,
} from './reglas'

const visitas = (n: number) => `${n} ${n === 1 ? 'visita' : 'visitas'}`
const fechaTexto = (iso: string | null, hoy: string) => (iso ? dicho(getMexicoDateKey(iso), hoy) : '')

export const Clientes: React.FC = () => {
  const { ir } = useNav()
  const [texto, setTexto] = useState('')
  const [busca, setBusca] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setBusca(texto.trim()), 300); return () => window.clearTimeout(t) }, [texto])
  // Sin búsqueda se muestran los que vinieron más recientemente.
  const { datos, error } = useDatos(`clientes:${busca}`, async () => (await getClientes({ search: busca, page: 1, limit: 30 })).data, 60_000)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Clientes" />
      <div className="nv-busca"><Buscador valor={texto} cambia={setTexto} pista="Nombre o teléfono" /></div>
      <main className="nv-aire nv-lisa">
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : datos.length ? datos.map((x) => (
          <Fila key={x.telefono} onClick={() => ir({ s: 'cliente', telefono: x.telefono, nombre: x.nombre || '' })}>
            <Avatar nombre={x.nombre || ''} /><Texto a={x.nombre || 'Sin nombre'} b={telefonoCorto(x.telefono)} />
            <span className={x.estado === 'baneado' ? 'nv-m-mal nv-peq' : 'nv-gris-t nv-peq'}>{x.estado === 'baneado' ? 'Bloqueado' : visitas(x.visitas)}</span>
          </Fila>
        )) : <Vacio titulo="Sin resultados">Revise el nombre o el teléfono.</Vacio>}
      </main>
    </div>
  )
}

const CitaDeCliente: React.FC<{ x: CitaAdmin; ahora: number }> = ({ x, ahora }) => {
  const { ir } = useNav()
  const t = x.visit_ticket
  return (
    <Fila onClick={() => ir({ s: 'cita', id: Number(x.id) })}>
      <Texto a={larga(fechaDeCita(x))} b={t ? queSeHizo(t) : `A las ${hora(x.inicio)}`} />
      {t ? <b>{pesos(calculateTicketTotal(t, fechaDeCita(x)))}</b> : <EstadoDe cita={x} ahora={ahora} />}
    </Fila>
  )
}
const ESTADO_APELACION: Record<string, string> = { pendiente_revision: 'Por revisar', en_revision: 'En revisión', resuelta: 'Resuelta', rechazada: 'Rechazada' }

export const Cliente: React.FC<{ telefono: string; nombre: string }> = ({ telefono, nombre }) => {
  const { currentDate } = usePos()
  const { ir, avisa } = useNav()
  const ahora = useAhora(60_000)
  const { datos: p, error, recarga } = useDatos(`cliente:${telefono}`, () => getCliente(telefono), 30_000)
  const [hoja, setHoja] = useState<'' | 'bloquear' | 'desbloquear' | 'faltas'>('')
  const [motivo, setMotivo] = useState('')
  const [cuantas, setCuantas] = useState(0)
  const [mas, setMas] = useState<{ citas: CitaAdmin[]; pagina: number; hay: boolean } | null>(null)
  const pide = useAccion()
  const n = p?.nombre || nombre || 'Sin nombre'
  const abre = (x: typeof hoja) => { setMotivo(''); setCuantas(p?.inasistencias || 0); setHoja(x) }
  const hecho = async (texto: string) => { await recarga(); refresca('clientes:'); avisa(texto) }
  const verMas = () => pide.haz(async () => {
    const r = await getCitasCliente(telefono, { page: (mas?.pagina || 0) + 1, limit: 30 })
    setMas((m) => ({ citas: [...(m?.citas || []), ...r.data], pagina: r.pagination.page, hay: r.pagination.page < r.pagination.totalPages }))
  }, 'No se pudieron cargar las citas.')
  const citas = mas?.citas || p?.citas_recientes || []
  const pasadas = citas.filter((x) => x.id !== p?.proxima_cita?.id)
  const bloqueado = p?.estado === 'baneado'
  return (
    <div className="nv-pan">
      <Cabeza titulo=""><Redondo i="chat" t={22} e="Abrir chat" onClick={() => ir({ s: 'chat', telefono, nombre: n })} /></Cabeza>
      <main className="nv-aire">
        <div className="nv-perfil">
          <Avatar nombre={n} l={88} /><h2>{n}</h2>
          {p && <p>{visitas(p.stats.finalizadas)}{p.fecha_creacion ? `, cliente desde el ${corta(getMexicoDateKey(p.fecha_creacion))} de ${getMexicoDateKey(p.fecha_creacion).slice(0, 4)}` : ''}</p>}
          <Telefono t={telefono} />
          {bloqueado && <Rotulo tono="rojo">Bloqueado</Rotulo>}
        </div>
        <Falla>{error}</Falla>
        {!p ? !error && <Cargando filas={4} /> : (
          <>
            {p.proxima_cita && (
              <button type="button" className="nv-prod nv-prox" onClick={() => ir({ s: 'cita', id: Number(p.proxima_cita!.id) })}>
                <Img n="agenda" l={46} /><span className="nv-texto"><small>Próxima cita</small><b>{dicho(fechaDeCita(p.proxima_cita), currentDate)} a las {hora(p.proxima_cita.inicio)}</b></span><Icono n="sigue" t={16} color="#b5b5b5" />
              </button>
            )}
            <div className="nv-tarjeta nv-sep">
              <Fila onClick={() => abre('faltas')}><Texto a="Inasistencias" b="A la segunda se bloquea" /><b className={p.inasistencias ? 'nv-m-mal' : ''}>{p.inasistencias || 0}</b></Fila>
              <Par a="Citas en total" b={p.stats.total} />
              {p.stats.canceladas > 0 && <Par a="Canceladas" b={p.stats.canceladas} />}
            </div>
            {(p.apelaciones_inasistencia || []).length > 0 && (
              <>
                <h2 className="nv-h3">Apelaciones</h2>
                <div className="nv-tarjeta">
                  {p.apelaciones_inasistencia!.map((x) => (
                    <Fila key={x.id} onClick={() => ir({ s: 'cita', id: Number(x.cita_id) })}><Texto a={x.justificacion} b={`Cita del ${x.cita_inicio ? larga(getMexicoDateKey(x.cita_inicio)).toLowerCase() : `folio ${x.cita_id}`}`} clase="nv-suelto" /><Rotulo tono="gris">{ESTADO_APELACION[x.status] || x.status.replace(/_/g, ' ')}</Rotulo></Fila>
                  ))}
                </div>
              </>
            )}
            {pasadas.length > 0 && (
              <>
                <h2 className="nv-h3">Citas</h2>
                <div className="nv-tarjeta">{pasadas.map((x) => <CitaDeCliente key={x.id} x={x} ahora={ahora} />)}</div>
                {(mas ? mas.hay : p.stats.total > citas.length) && <Boton tipo="texto" ocupado={pide.ocupado} onClick={() => { void verMas() }}>Ver más citas</Boton>}
                <Falla>{pide.error}</Falla>
              </>
            )}
            {p.historial_eventos.length > 0 && (
              <>
                <h2 className="nv-h3">Bloqueos</h2>
                <div className="nv-tarjeta">
                  {p.historial_eventos.map((x) => <Fila key={x.id}><Texto a={x.reason_type === 'ban' ? 'Se bloqueó' : 'Se desbloqueó'} b={`${fechaTexto(x.created_at, currentDate)}${x.motivo ? `. ${x.motivo}` : ''}`} clase="nv-suelto" /></Fila>)}
                </div>
              </>
            )}
            <Boton tipo={bloqueado ? 'texto' : 'texto-rojo'} className="nv-sep" onClick={() => abre(bloqueado ? 'desbloquear' : 'bloquear')}>{bloqueado ? 'Desbloquear cliente' : 'Bloquear cliente'}</Boton>
          </>
        )}
      </main>
      {hoja === 'bloquear' && (
        <Pregunta titulo={`¿Bloquear a ${n}?`} sub="No podrá agendar citas hasta que lo desbloquee." si="Bloquear cliente" rojo cierra={() => setHoja('')} falta={motivo.trim().length < 5}
          hacer={async () => { await banearCliente(telefono, motivo.trim()); await hecho('Cliente bloqueado') }}>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo" aria-label="Motivo" maxLength={300} className="nv-campo nv-abajo" />
        </Pregunta>
      )}
      {hoja === 'desbloquear' && <Pregunta titulo={`¿Desbloquear a ${n}?`} sub="Podrá volver a agendar citas." si="Desbloquear cliente" cierra={() => setHoja('')} hacer={async () => { await desbanearCliente(telefono); await hecho('Cliente desbloqueado') }} />}
      {hoja === 'faltas' && (
        <Pregunta titulo="Ajustar inasistencias" sub="Cambia el contador del cliente; sus citas quedan como están." si="Guardar" cierra={() => setHoja('')} falta={cuantas === (p?.inasistencias || 0) || motivo.trim().length < 5}
          hacer={async () => { const r = await ajustarInasistencias(telefono, cuantas, motivo.trim()); await hecho(r.notificationSyncPending ? 'Ajustado; el aviso está en camino' : 'Inasistencias ajustadas') }}>
          <div className="nv-cuatro nv-tres">{[0, 1, 2].map((x) => <Chip key={x} on={cuantas === x} onClick={() => setCuantas(x)}>{x}</Chip>)}</div>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo" aria-label="Motivo" maxLength={300} className="nv-campo nv-abajo" />
        </Pregunta>
      )}
    </div>
  )
}

const RESPUESTA: Record<string, string> = { wait_other: 'La dejó pasar', slot_taken: 'Ya estaba ocupada', left_waitlist: 'Salió de la lista' }
export const Espera: React.FC = () => {
  const { currentDate } = usePos()
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useDatos('espera', async () => (await getWaitlist()).days)
  const [elegido, setElegido] = useState('')
  const [persona, setPersona] = useState<{ x: WaitlistCliente; turno: number } | null>(null)
  const dias = (datos || []).filter((d) => d.clients.length)
  const dia = dias.find((d) => d.date === elegido) || dias.find((d) => d.clients.some(esperando)) || dias[0]
  const fila = dia?.clients.filter(esperando) || []
  const agendaron = dia?.clients.filter((x) => !esperando(x) && (x.agendo || x.status === 'booked_other')) || []
  const fuera = dia?.clients.filter((x) => !esperando(x) && !agendaron.includes(x)) || []
  const libre = dia ? horaLibre(dia.clients, ahora) : null
  const avisados = libre ? libre.grupos.filter((x) => x !== null).length : 0
  const falta = libre ? Math.max(0, Math.ceil((libre.ultimo + CADA_GRUPO_MS - ahora) / 60_000)) : 0
  const grupos: WaitlistCliente[][] = []
  for (let i = 0; i < fila.length; i += POR_GRUPO) grupos.push(fila.slice(i, i + POR_GRUPO))
  const ultimaRespuesta = (x: WaitlistCliente) => { const o = x.offered_times[x.offered_times.length - 1]; return o?.customerResponse ? RESPUESTA[o.customerResponse] || '' : '' }
  return (
    <div className="nv-pan">
      <Cabeza titulo="Lista de espera" />
      <main className="nv-aire">
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : !dia ? <Vacio titulo="Nadie espera un lugar">Quienes se anoten por WhatsApp aparecerán aquí.</Vacio> : (
          <>
            <div className="nv-chips nv-chips-0">{dias.map((d) => <Chip key={d.date} on={d === dia} onClick={() => setElegido(d.date)}>{dicho(d.date, currentDate)}<span className="nv-num">{d.clients.filter(esperando).length}</span></Chip>)}</div>
            <h2 className="nv-esp-t">{fila.length === 1 ? '1 persona espera' : `${fila.length} personas esperan`}</h2>
            <p className="nv-esp-s">un lugar para el {larga(dia.date).toLowerCase()}</p>
            {libre ? (
              <section className="nv-libre">
                <h3>Se liberó la hora de las {libre.hora}</h3>
                <p>Se avisa a 5 personas cada 10 minutos hasta que alguien la tome.</p>
                {libre.grupos.length > 0 && <div className="nv-fases">{libre.grupos.map((x, i) => <span key={i}><i style={{ width: x === null ? '0%' : '100%' }} /></span>)}</div>}
                <b>{avisados >= libre.grupos.length ? 'Ya se avisó a todos' : falta ? `Siguiente grupo en ${falta} min` : 'Avisando al siguiente grupo'}</b>
              </section>
            ) : fila.length > 0 && <p className="nv-esp-n">Cuando se libere una hora, se avisará a 5 personas cada 10 minutos, por orden de llegada.</p>}
            {grupos.map((g, i) => (
              <section key={i}>
                <h2 className="nv-h3"><span>{ORDINALES[i] || `${i + 1}.º`} grupo</span>{libre && <small className={libre.grupos[i] ? 'nv-m-bien' : 'nv-gris-t'}>{libre.grupos[i] ? `Avisado a las ${hora(libre.grupos[i])}` : 'En espera'}</small>}</h2>
                <div className="nv-tarjeta">
                  {g.map((x, j) => (
                    <Fila key={x.id} onClick={() => setPersona({ x, turno: i * POR_GRUPO + j + 1 })}>
                      <span className="nv-turno">{i * POR_GRUPO + j + 1}</span><Texto a={x.nombre || 'Sin nombre'} b={telefonoCorto(x.telefono)} />
                      {ultimaRespuesta(x) && <span className="nv-gris-t nv-peq">{ultimaRespuesta(x)}</span>}
                    </Fila>
                  ))}
                </div>
              </section>
            ))}
            {agendaron.length > 0 && (
              <>
                <h2 className="nv-h3">Ya agendaron</h2>
                <div className="nv-tarjeta">{agendaron.map((x) => <Fila key={x.id} onClick={x.telefono ? () => ir({ s: 'cliente', telefono: x.telefono!, nombre: x.nombre || '' }) : undefined}><Icono n="listo" color="#15803d" /><Texto a={x.nombre || 'Sin nombre'} b={x.status === 'booked_other' ? 'Agendó por su cuenta' : 'Tomó un lugar de la lista'} /></Fila>)}</div>
              </>
            )}
            {fuera.length > 0 && (
              <>
                <h2 className="nv-h3">Ya no esperan</h2>
                <div className="nv-tarjeta">{fuera.map((x) => <Fila key={x.id}><Texto a={x.nombre || 'Sin nombre'} b={x.status === 'cancelled' ? 'Salió de la lista' : 'Venció'} /></Fila>)}</div>
              </>
            )}
          </>
        )}
      </main>
      {persona && (
        <Hoja titulo={persona.x.nombre || 'Sin nombre'} cierra={() => setPersona(null)}
          sub={<>{telefonoCorto(persona.x.telefono)}<br />{`Lugar ${persona.turno} de la lista`}{persona.x.offered_times.length ? `. Se le ha avisado de ${persona.x.offered_times.length} ${persona.x.offered_times.length === 1 ? 'hora' : 'horas'}: ${persona.x.offered_times.map((o) => o.time).join(', ')}.` : '.'}</>}>
          {persona.x.telefono && (
            <div className="nv-pila">
              <Boton onClick={() => { const { x } = persona; setPersona(null); ir({ s: 'chat', telefono: x.telefono!, nombre: x.nombre || '' }) }}>Abrir chat</Boton>
              <Boton tipo="gris" onClick={() => { const { x } = persona; setPersona(null); ir({ s: 'cliente', telefono: x.telefono!, nombre: x.nombre || '' }) }}>Ver perfil</Boton>
            </div>
          )}
        </Hoja>
      )}
    </div>
  )
}
