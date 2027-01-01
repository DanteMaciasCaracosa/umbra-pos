// Lista de espera: los días, cómo va cada uno, la hora que se está ofreciendo y la fila por orden de llegada.
import React, { useState } from 'react'
import { usePos } from '../context/PosContext'
import { esAdmin } from '../utils/adminAuth'
import { getWaitlist } from '../utils/adminApi'
import { Avatar, Boton, Cabeza, Cargando, Falla, Hoja, Img, Rotulo, Telefono, useAhora, useDatos, useNav } from './base'
import { Icono } from './iconos'
import { CADA_GRUPO_MS, POR_GRUPO, abreviado, esperando, horaLibre, larga, minuscula, momento, ofertasDe, resumenEspera, seAnoto, type EnCola, type HoraLibre } from './reglas'

const PRIMEROS = 5
const personas = (n: number) => (n === 1 ? 'persona en espera' : 'personas en espera')
// El gerente ve el turno de cada quien, nunca su nombre ni su teléfono.
const nombreDe = (q: EnCola) => (esAdmin() ? q.x.nombre?.trim() || 'Sin nombre' : q.turno ? `Turno ${q.turno}` : 'Cliente')

/** La hora que se liberó: a quiénes ya se avisó y cuánto falta para avisar a los siguientes. */
const Ofreciendo: React.FC<{ libre: HoraLibre; esperan: number; ahora: number }> = ({ libre, esperan, ahora }) => {
  const avisados = Math.min(esperan, libre.grupos.filter((x) => x !== null).length * POR_GRUPO)
  const falta = Math.max(1, Math.ceil((libre.ultimo + CADA_GRUPO_MS - ahora) / 60_000))
  return (
    <section className="nv-ofrece" aria-label={`Se liberó la hora de las ${libre.hora}`}>
      <div><span><i aria-hidden="true" />Ofreciendo ahora</span><b>{libre.hora}</b></div>
      <div className="nv-ofrece-p" aria-hidden="true">{Array.from({ length: Math.min(esperan, 30) }, (_, i) => <i key={i} className={i < avisados ? 'nv-on' : ''} />)}</div>
      <p><span>{avisados} de {esperan} {esperan === 1 ? 'avisado' : 'avisados'}</span><span>{avisados >= esperan ? 'Ya se avisó a todos' : `Siguiente aviso en ${falta} min`}</span></p>
    </section>
  )
}

const Persona: React.FC<{ q: EnCola; esperan: number; hoy: string; cierra: () => void }> = ({ q, esperan, hoy, cierra }) => {
  const { ir } = useNav()
  const { x } = q
  const nombre = nombreDe(q)
  const pasos = [...ofertasDe(x).map((o) => ({ k: o.llave, tono: o.tono, a: `${o.hora}`, b: o.que, c: momento(o.cuando, hoy) })), ...(x.anotado ? [{ k: 'anotado', tono: 'gris' as const, a: 'Se anotó en la lista', b: '', c: momento(x.anotado, hoy) }] : [])]
  const abre = (s: 'chat' | 'cliente') => { cierra(); ir({ s, telefono: x.telefono!, nombre: x.nombre || '' }) }
  return (
    <Hoja e={nombre} cierra={cierra}>
      <div className="nv-esp-q">
        <Avatar nombre={esAdmin() ? x.nombre || '' : ''} l={68} />
        <h2>{nombre}</h2>
        {q.turno ? <p>Lugar {q.turno} de {esperan}</p> : <Rotulo tono={q.estado === 'agendo' ? 'verde' : 'gris'}>{q.texto}</Rotulo>}
      </div>
      {esAdmin() && <Telefono t={x.telefono} />}
      {pasos.length > 0 && (
        <ol className="nv-pasos">
          {pasos.map((p) => <li key={p.k} className={`nv-paso-${p.tono}`}><i aria-hidden="true" /><p><b>{p.a}</b>{p.b && <span>{p.b}</span>}</p>{p.c && <small>{p.c}</small>}</li>)}
        </ol>
      )}
      {esAdmin() && x.telefono && <div className="nv-pila nv-sep"><Boton onClick={() => abre('chat')}>Abrir chat</Boton><Boton tipo="gris" onClick={() => abre('cliente')}>Ver perfil</Boton></div>}
    </Hoja>
  )
}

export const Espera: React.FC = () => {
  const ahora = useAhora()
  const { currentDate: hoy } = usePos()
  const { datos, error } = useDatos('espera', async () => (await getWaitlist()).days)
  const [elegido, setElegido] = useState('')
  const [todos, setTodos] = useState(false)
  const [persona, setPersona] = useState('')
  const dias = datos || []
  const dia = dias.find((d) => d.date === elegido) || dias.find((d) => d.clients.some(esperando)) || dias.find((d) => d.clients.length) || dias[0]
  const { cola, esperan, agendaron, salieron, ofrecidas } = resumenEspera(dia?.clients || [])
  const libre = dia ? horaLibre(dia.clients, ahora) : null
  const abierta = cola.find((q) => q.x.id === persona)
  const partes = [{ t: 'En espera', n: esperan, c: 'espera' }, { t: 'Agendaron', n: agendaron, c: 'agendo' }, { t: 'Salieron', n: salieron, c: 'fuera' }]
  return (
    <div className="nv-pan">
      <Cabeza titulo="Lista de espera" />
      {dias.length > 0 && (
        <div className="nv-dias nv-dias-e"><div>
          {dias.map((d) => {
            const n = d.clients.filter(esperando).length
            return (
              <button key={d.date} type="button" aria-pressed={d === dia} aria-label={`${larga(d.date)}, ${n} en espera`} className={d.clients.length ? '' : 'nv-sola'} onClick={() => { setElegido(d.date); setTodos(false) }}>
                <small>{d.date === hoy ? 'Hoy' : abreviado(d.date)}</small><b>{Number(d.date.slice(8))}</b>{n > 0 && <i>{n}</i>}
              </button>
            )
          })}
        </div></div>
      )}
      <main className="nv-aire nv-espera">
        <Falla>{error}</Falla>
        {!dia ? !error && <Cargando /> : (
          <>
            <aside>
              <section className="nv-esp-r">
                <div><p>{larga(dia.date)}</p><b>{esperan}</b><span>{personas(esperan)}</span></div>
                <Img n="espera" l={112} />
                {cola.length === 0 ? <p className="nv-esp-0">Quienes se anoten por WhatsApp para este día aparecerán aquí, por orden de llegada.</p> : (
                  <>
                    <div className="nv-esp-b" aria-hidden="true">{partes.filter((x) => x.n).map((x) => <i key={x.c} className={`nv-b-${x.c}`} style={{ flexGrow: x.n }} />)}</div>
                    <dl>{partes.map((x) => <div key={x.c}><dt><i className={`nv-b-${x.c}`} aria-hidden="true" />{x.t}</dt><dd>{x.n}</dd></div>)}</dl>
                  </>
                )}
              </section>
              {libre && esperan > 0 && <Ofreciendo libre={libre} esperan={esperan} ahora={ahora} />}
            </aside>
            {cola.length ? (
              <section className="nv-esp-f">
                <header><h2>La fila</h2><p>{ofrecidas ? `${ofrecidas} ${ofrecidas === 1 ? 'hora ofrecida' : 'horas ofrecidas'}` : 'Por orden de llegada'}</p></header>
                <div className="nv-cola">
                  {cola.slice(0, todos ? undefined : PRIMEROS).map((q) => {
                    const o = q.estado === 'espera' ? ofertasDe(q.x)[0] : undefined
                    return (
                      <button key={q.x.id} type="button" onClick={() => setPersona(q.x.id)} className={`nv-cola-${q.estado}`}>
                        <i>{q.estado === 'agendo' ? <Icono n="listo" t={19} /> : q.turno || <Icono n="cerrar" t={15} />}</i>
                        <span>
                          <b>{nombreDe(q)}</b>
                          <small>{q.estado === 'espera' ? seAnoto(q.x.anotado, hoy) || 'En espera' : q.texto}</small>
                          {o && <span className={`nv-oferta nv-oferta-${o.tono}`}>{o.hora}<span>{minuscula(o.que)}</span></span>}
                        </span>
                        <Icono n="sigue" t={16} color="#b5b5b5" />
                      </button>
                    )
                  })}
                </div>
                {cola.length > PRIMEROS && <Boton tipo="gris" className="nv-mas" onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : `Ver más (${cola.length - PRIMEROS})`}</Boton>}
              </section>
            ) : null}
          </>
        )}
      </main>
      {abierta && <Persona q={abierta} esperan={esperan} hoy={hoy} cierra={() => setPersona('')} />}
    </div>
  )
}
