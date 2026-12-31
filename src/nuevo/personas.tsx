import React, { useEffect, useState } from 'react'
import type { CitaAdmin } from '../types'
import { usePos } from '../context/PosContext'
import { ajustarInasistencias, banearCliente, desbanearCliente, getCitasCliente, getCliente, getClientes, getWaitlist } from '../utils/adminApi'
import { calculateTicketTotal } from '../utils/calculations'
import { getMexicoDateKey } from '../utils/formatting'
import {
  Atajo, Atajos, Avatar, Boton, Buscador, Cabeza, Cargando, Chip, EstadoDe, Falla, Fila, Hoja, Pregunta, Rotulo, Telefono, Texto, Vacio, refresca, useAccion, useAhora, useDatos, useNav,
} from './base'
import { Icono } from './iconos'
import { Dia } from './tiempo'
import {
  CADA_GRUPO_MS, MESES, POR_GRUPO, abreviado, colaDe, dicho, esperando, fechaDeCita, hora, horaLibre, larga, mayuscula, mesLargo, pesos, queSeHizo, telefonoCorto, type EnCola,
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
      <Dia k={fechaDeCita(x)} />
      <Texto a={t ? queSeHizo(t) : 'Cita'} b={`A las ${hora(x.inicio)}`} />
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
  const meses: Array<[string, CitaAdmin[]]> = []
  for (const x of pasadas) {
    const m = fechaDeCita(x).slice(0, 7)
    if (meses[meses.length - 1]?.[0] === m) meses[meses.length - 1][1].push(x); else meses.push([m, [x]])
  }
  return (
    <div className="nv-pan">
      <Cabeza titulo="Cliente" />
      <main className="nv-aire">
        <section className="nv-quien">
          <Avatar nombre={n} l={72} />
          <div><h2>{n}</h2><p>{p?.fecha_creacion ? `Cliente desde ${mesLargo(getMexicoDateKey(p.fecha_creacion).slice(0, 7)).toLowerCase().replace(' ', ' de ')}` : ' '}</p></div>
          {bloqueado && <Rotulo tono="rojo">Bloqueado</Rotulo>}
          <Telefono t={telefono} />
        </section>
        <Atajos><Atajo i="telefono" t="Llamar" tel={telefono} /><Atajo i="chat" t="Chat" onClick={() => ir({ s: 'chat', telefono, nombre: n })} /></Atajos>
        <Falla>{error}</Falla>
        {!p ? !error && <Cargando filas={4} /> : (
          <>
            <div className="nv-marcas">
              <p><b>{p.stats.finalizadas}</b><span>{p.stats.finalizadas === 1 ? 'Visita' : 'Visitas'}</span></p>
              <button type="button" aria-label={`Inasistencias: ${p.inasistencias || 0}. Ajustar`} onClick={() => abre('faltas')}><b className={p.inasistencias ? 'nv-m-mal' : ''}>{p.inasistencias || 0}</b><span>Inasistencias<Icono n="editar" t={14} /></span></button>
              <p><b>{p.stats.canceladas}</b><span>Canceladas</span></p>
            </div>
            {p.proxima_cita && (
              <button type="button" className="nv-prox" onClick={() => ir({ s: 'cita', id: Number(p.proxima_cita!.id) })}>
                <span className="nv-texto"><small>Próxima cita</small><b>{dicho(fechaDeCita(p.proxima_cita), currentDate)}, {hora(p.proxima_cita.inicio)}</b></span><Icono n="sigue" t={16} />
              </button>
            )}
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
                {meses.map(([m, lista]) => (
                  <section key={m}>
                    <h2 className="nv-h3">{mayuscula(MESES[Number(m.slice(5)) - 1])}{m.slice(0, 4) === currentDate.slice(0, 4) ? '' : ` de ${m.slice(0, 4)}`}</h2>
                    <div className="nv-tarjeta">{lista.map((x) => <CitaDeCliente key={x.id} x={x} ahora={ahora} />)}</div>
                  </section>
                ))}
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

const PRIMEROS = 5
/** Una sola fila por día: los primeros cinco a la vista y los demás con un toque. */
export const Espera: React.FC = () => {
  const { ir } = useNav()
  const ahora = useAhora()
  const { datos, error } = useDatos('espera', async () => (await getWaitlist()).days)
  const [elegido, setElegido] = useState('')
  const [todos, setTodos] = useState(false)
  const [persona, setPersona] = useState<EnCola | null>(null)
  const dias = (datos || []).filter((d) => d.clients.length)
  const dia = dias.find((d) => d.date === elegido) || dias.find((d) => d.clients.some(esperando)) || dias[0]
  const cola = dia ? colaDe(dia.clients) : []
  const esperan = cola.filter((x) => x.estado === 'espera').length
  const libre = dia ? horaLibre(dia.clients, ahora) : null
  const avisados = libre ? Math.min(esperan, libre.grupos.filter((x) => x !== null).length * POR_GRUPO) : 0
  const falta = libre ? Math.max(1, Math.ceil((libre.ultimo + CADA_GRUPO_MS - ahora) / 60_000)) : 0
  return (
    <div className="nv-pan">
      <Cabeza titulo="Lista de espera" />
      <main className="nv-aire nv-espera">
        <Falla>{error}</Falla>
        {!datos ? !error && <Cargando /> : !dia ? <Vacio titulo="Nadie espera un lugar">Quienes se anoten por WhatsApp aparecerán aquí.</Vacio> : (
          <>
            {dias.length > 1 && (
              <div className="nv-chips-v nv-espera-d">
                {dias.map((d) => <Chip key={d.date} on={d === dia} aria-label={`${larga(d.date)}, ${d.clients.filter(esperando).length} en espera`} onClick={() => { setElegido(d.date); setTodos(false) }}>{abreviado(d.date)} {Number(d.date.slice(8))}<span className="nv-num">{d.clients.filter(esperando).length}</span></Chip>)}
              </div>
            )}
            <div className="nv-dia"><h2>{larga(dia.date)}</h2><p>{esperan === 1 ? '1 en espera' : `${esperan} en espera`}</p></div>
            {libre && <p className="nv-libre">Se liberó la hora de las <b>{libre.hora}</b> {avisados >= esperan ? 'Ya se avisó a todos.' : `Avisados: ${avisados} de ${esperan}. El siguiente aviso sale en ${falta} min.`}</p>}
            <div className="nv-tarjeta nv-cola">
              {cola.slice(0, todos ? undefined : PRIMEROS).map((q) => (
                <button key={q.x.id} type="button" onClick={() => setPersona(q)} className={`nv-cola-${q.estado}`}>
                  <i>{q.estado === 'agendo' ? <Icono n="listo" t={18} /> : q.turno}</i><Texto a={q.x.nombre || 'Sin nombre'} b={q.texto || telefonoCorto(q.x.telefono)} /><Icono n="sigue" t={16} color="#b5b5b5" />
                </button>
              ))}
            </div>
            {cola.length > PRIMEROS && <Boton tipo="gris" className="nv-sep" onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : `Ver más (${cola.length - PRIMEROS})`}</Boton>}
          </>
        )}
      </main>
      {persona && (
        <Hoja titulo={persona.x.nombre || 'Sin nombre'} sub={[persona.turno ? `Lugar ${persona.turno} de la lista` : '', persona.texto].filter(Boolean).join('. ')} cierra={() => setPersona(null)}>
          <Telefono t={persona.x.telefono} />
          {persona.x.telefono && (
            <div className="nv-pila nv-sep">
              <Boton onClick={() => { const { x } = persona; setPersona(null); ir({ s: 'chat', telefono: x.telefono!, nombre: x.nombre || '' }) }}>Abrir chat</Boton>
              <Boton tipo="gris" onClick={() => { const { x } = persona; setPersona(null); ir({ s: 'cliente', telefono: x.telefono!, nombre: x.nombre || '' }) }}>Ver perfil</Boton>
            </div>
          )}
        </Hoja>
      )}
    </div>
  )
}
