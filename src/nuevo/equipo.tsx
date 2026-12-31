import React, { useEffect, useMemo, useState } from 'react'
import type { Barbero as DatosDeBarbero, BarberId, RetardoBarbero } from '../types'
import { usePos } from '../context/PosContext'
import {
  agregarBarbero, corregirRetardo, darDeAltaBarbero, darDeBajaBarbero, deshacerRetardo, editarBarbero, previsualizarRetardo, registrarRetardo, type RetardoPreview,
} from '../utils/adminApi'
import { getCleaningRotationWeeks } from '../utils/cleaningRotation.js'
import { barbero, conservaDe, fasesDelDia, nombreBarbero, trabaja } from '../utils/equipo'
import {
  Boton, Busto, Cabeza, Chip, Falla, Fila, Hoja, Img, Interruptor, Par, Pregunta, Redondo, Texto, useAccion, useNav,
} from './base'
import { Icono } from './iconos'
import { Dia } from './tiempo'
import { corta, dicho, digitos, horaTexto, larga, masDias, mayuscula, pesos, telefonoCorto } from './reglas'

const ahoraMexico = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())
const mueve = (hhmm: string, n: number) => { const [h, m] = hhmm.split(':').map(Number); const t = Math.max(0, Math.min(1439, h * 60 + m + n)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }

const Retardo: React.FC<{ previo?: RetardoBarbero; cierra: () => void }> = ({ previo, cierra }) => {
  const { refrescarCaja, currentDate } = usePos()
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
        if (x.alreadyRegistered) setNota(`Ya hay un retardo de ${nombreBarbero(quien)} registrado hoy.`)
        else if (!x.eligible) setNota(x.message)
        else setVista(x)
      }).catch((e: unknown) => { if (vigente) setNota(e instanceof globalThis.Error ? e.message : 'No se pudo calcular el descuento.') })
    }, 300)
    return () => { vigente = false; window.clearTimeout(t) }
  }, [quien, llego, previo?.attendanceDate, previo?.id, setError])
  return (
    <Hoja titulo={previo ? 'Corregir retardo' : 'Registrar retardo'} cierra={cierra}>
      {previo ? <p className="nv-hoja-s">{nombreBarbero(previo.barberId)}, {larga(previo.attendanceDate).toLowerCase()}</p> : (
        <div className="nv-trio">{fasesDelDia(currentDate).map((x) => <button key={x.id} type="button" aria-pressed={quien === x.id} onClick={() => setQuien(x.id)} className={quien === x.id ? 'nv-on' : ''}><Busto gerente={x.gerente} l={54} />{x.nombre}</button>)}</div>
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
          avisa(previo ? 'Retardo corregido' : `Retardo de ${nombreBarbero(quien)} registrado`)
        }, 'No se pudo guardar el retardo.').then((bien) => { if (bien) cierra() })
      }}>Guardar retardo</Boton>
    </Hoja>
  )
}

const Retardos: React.FC<{ de?: BarberId }> = ({ de }) => {
  const { retardos, currentDate, refrescarCaja } = usePos()
  const { avisa } = useNav()
  const [elegido, setElegido] = useState<RetardoBarbero | null>(null)
  const [modo, setModo] = useState<'' | 'editar' | 'anular'>('')
  const [todos, setTodos] = useState(false)
  const lista = (retardos || []).filter((x) => !de || x.barberId === de)
  const cierra = () => { setElegido(null); setModo('') }
  const quien = elegido ? nombreBarbero(elegido.barberId) : ''
  return (
    <>
      <h2 className="nv-h3">Retardos</h2>
      {!lista.length ? <p className="nv-esp-n">{retardos ? 'Sin retardos registrados.' : 'No se pudieron cargar los retardos.'}</p> : (
        <div className="nv-tarjeta">
          {lista.slice(0, todos ? undefined : 5).map((x) => (
            <Fila key={x.id} onClick={() => setElegido(x)} clase={x.voidedAt ? 'nv-anulado' : ''}>
              <Dia k={x.attendanceDate} />
              <Texto a={de ? `Llegó a las ${horaTexto(x.arrivalTime)}` : nombreBarbero(x.barberId)} b={x.voidedAt ? 'Anulado' : de ? dicho(x.attendanceDate, currentDate) : `Llegó a las ${horaTexto(x.arrivalTime)}`} /><b>{pesos(-x.deductionAmount)}</b>
            </Fila>
          ))}
        </div>
      )}
      {lista.length > 5 && !todos && <Boton tipo="texto" onClick={() => setTodos(true)}>Ver todos</Boton>}
      {elegido && !modo && (
        <Hoja titulo={quien} sub={`${larga(elegido.attendanceDate)}, llegó a las ${horaTexto(elegido.arrivalTime)}`} cierra={cierra}>
          <div className="nv-tarjeta nv-abajo">
            <Par a="Descuento" b={pesos(-elegido.deductionAmount)} /><Par a="Registró" b={mayuscula(elegido.registeredBy === 'admin' ? 'administrador' : 'gerente')} />
            {(elegido.editHistory || []).map((x, i) => <Par key={i} a="Antes" b={`${horaTexto(x.previous.arrivalTime)}, ${pesos(-x.previous.deductionAmount)}`} />)}
          </div>
          {elegido.voidedAt ? <p className="nv-hoja-s">Este retardo está anulado.</p> : <div className="nv-pila"><Boton onClick={() => setModo('editar')}>Corregir la hora</Boton><Boton tipo="texto-rojo" onClick={() => setModo('anular')}>Anular retardo</Boton></div>}
        </Hoja>
      )}
      {elegido && modo === 'editar' && <Retardo previo={elegido} cierra={cierra} />}
      {elegido && modo === 'anular' && (
        <Pregunta titulo="¿Anular el retardo?" sub={`${quien} recupera ${pesos(elegido.deductionAmount)} en su pago de ese día.`} si="Anular retardo" rojo cierra={cierra}
          hacer={async () => { await deshacerRetardo(elegido.id); await refrescarCaja().catch(() => undefined); avisa('Retardo anulado') }} />
      )}
    </>
  )
}

const cargo = (x: DatosDeBarbero) => (x.gerente ? 'Gerente' : 'Barbero')
export const Barberos: React.FC = () => {
  const { retardos, currentDate, equipo, refrescarCaja } = usePos()
  const { ir, avisa } = useNav()
  const [hoja, setHoja] = useState(false)
  const [regresa, setRegresa] = useState<DatosDeBarbero | null>(null)
  const activos = fasesDelDia(currentDate)
  const fuera = (equipo || []).filter((x) => x.periodos.length > 0 && !trabaja(x, currentDate))
  return (
    <div className="nv-pan">
      <Cabeza titulo="Barberos" />
      <main className="nv-aire">
        <div className="nv-equipo">
          {activos.map((x, i) => {
            const tarde = (retardos || []).find((y) => y.barberId === x.id && y.attendanceDate === currentDate && !y.voidedAt)
            const ultimo = x.periodos[x.periodos.length - 1].hasta
            return (
              // Sin la lista del servidor no hay nada que editar: se muestra el equipo y ya.
              <button key={x.id} type="button" disabled={!equipo} onClick={() => ir({ s: 'barbero', id: x.id })} className={x.gerente ? 'nv-gerente' : ''}>
                <Busto gerente={x.gerente} l={84} />
                <span className="nv-texto"><b>{x.nombre}</b><small className={x.gerente ? 'nv-cargo' : ''}>{cargo(x)}</small><small>Fase {i + 1}, recibe {conservaDe(x.id, currentDate)}{'\u00a0'}%</small>{tarde && <small className="nv-m-mal">Llegó a las {horaTexto(tarde.arrivalTime)}</small>}{ultimo && <small className="nv-m-aviso">Hoy es su último día</small>}</span>
                {equipo && <Icono n="sigue" t={16} color="#b5b5b5" />}
              </button>
            )
          })}
          {equipo && <button type="button" className="nv-agrega" onClick={() => ir({ s: 'barbero' })}><Img n="barbero_mas" l={84} /><span className="nv-texto"><b>Agregar barbero</b></span></button>}
        </div>
        <Retardos />
        {fuera.length > 0 && (
          <>
            <h2 className="nv-h3">Ya no trabajan</h2>
            <div className="nv-tarjeta">{fuera.map((x) => <Fila key={x.id} onClick={() => setRegresa(x)}><Texto a={x.nombre} b={`Hasta el ${corta(x.periodos[x.periodos.length - 1].hasta || currentDate)}`} /></Fila>)}</div>
          </>
        )}
      </main>
      <footer className="nv-pie"><Boton onClick={() => setHoja(true)}>Registrar retardo</Boton></footer>
      {hoja && <Retardo cierra={() => setHoja(false)} />}
      {regresa && (
        <Pregunta titulo={`¿${regresa.nombre} vuelve a trabajar?`} sub="Desde hoy aparecerá en los tickets, el reparto, las fases y la limpieza." si="Dar de alta" cierra={() => setRegresa(null)}
          hacer={async () => { await darDeAltaBarbero(regresa.id); await refrescarCaja(); avisa(`${regresa.nombre} está de alta`) }} />
      )}
    </div>
  )
}

/** Alta y edición de un barbero. Lo que ya ganó en otros días no cambia con nada de esto. */
export const Barbero: React.FC<{ id?: string }> = ({ id }) => {
  const { currentDate, refrescarCaja } = usePos()
  const { atras, avisa } = useNav()
  const previo = id ? barbero(id) : undefined
  const activos = fasesDelDia(currentDate)
  const lugar = activos.findIndex((x) => x.id === id) + 1
  const [nombre, setNombre] = useState(previo?.nombre || '')
  const [telefono, setTelefono] = useState(telefonoCorto(previo?.telefono))
  const [gerente, setGerente] = useState(previo?.gerente || false)
  const [parte, setParte] = useState(String(previo ? conservaDe(previo.id, currentDate) : 60))
  const [fase, setFase] = useState(lugar)
  const [baja, setBaja] = useState(false)
  const [ultimo, setUltimo] = useState(currentDate)
  const { ocupado, error, haz } = useAccion()
  const conserva = Number(parte)
  const bien = nombre.trim().length > 1 && parte !== '' && conserva <= 100 && [0, 10].includes(digitos(telefono).length)
  const cambio = !previo || nombre.trim() !== previo.nombre || digitos(telefono) !== (previo.telefono || '') || gerente !== previo.gerente || conserva !== conservaDe(previo.id, currentDate) || fase !== lugar
  const mueve5 = (n: number) => setParte(String(Math.max(0, Math.min(100, conserva + n))))
  const guardar = async () => {
    const datos = { nombre: nombre.trim(), telefono: digitos(telefono), gerente, conserva }
    if (previo) await editarBarbero(previo.id, { ...datos, ...(fase !== lugar ? { fase } : {}) })
    else await agregarBarbero(datos)
    await refrescarCaja().catch(() => undefined)
    atras()
    avisa(previo ? 'Cambios guardados' : `${datos.nombre} está de alta`)
  }
  return (
    <div className="nv-pan">
      <Cabeza titulo={previo ? 'Editar barbero' : 'Agregar barbero'} />
      <main className="nv-aire">
        <section className={`nv-ficha-b ${gerente ? 'nv-gerente' : ''}`}><Busto gerente={gerente} l={136} /><h2>{nombre.trim() || 'Nombre'}</h2><p className={gerente ? 'nv-cargo' : ''}>{gerente ? 'Gerente' : 'Barbero'}</p></section>
        <div className="nv-forma">
          <label><span>Nombre</span><input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={30} autoComplete="off" autoCapitalize="words" className="nv-campo" /></label>
          <label><span>Teléfono</span><input type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={16} autoComplete="off" placeholder="Opcional" className="nv-campo" /></label>
        </div>
        <Interruptor on={gerente} cambia={setGerente}>Gerente</Interruptor>
        <div className="nv-ajuste">
          <span className="nv-texto"><b>Recibe de cada servicio</b><small>{previo ? 'El cambio cuenta desde hoy' : 'El resto es para UMBRA'}</small></span>
          <div className="nv-paso"><Redondo i="menos" t={18} e="Bajar 5 %" disabled={conserva <= 0} onClick={() => mueve5(-5)} /><label><input inputMode="numeric" value={parte} onChange={(e) => setParte(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Porcentaje que recibe" /><span>%</span></label><Redondo i="mas" t={18} e="Subir 5 %" disabled={conserva >= 100} onClick={() => mueve5(5)} /></div>
        </div>
        {previo && lugar > 0 && activos.length > 1 && (
          <div className="nv-ajuste"><b>Fase en la visita</b><div className="nv-chips-v">{activos.map((x, i) => <Chip key={x.id} on={fase === i + 1} onClick={() => setFase(i + 1)}>{i + 1}</Chip>)}</div></div>
        )}
        <Falla>{error}</Falla>
        {previo && (
          <>
            <Retardos de={previo.id} />
            {!previo.periodos[previo.periodos.length - 1].hasta && activos.length > 1 && <Boton tipo="texto-rojo" className="nv-sep" onClick={() => setBaja(true)}>Dar de baja</Boton>}
          </>
        )}
      </main>
      <footer className="nv-pie"><Boton ocupado={ocupado} disabled={!bien || !cambio} onClick={() => { void haz(guardar, 'No se pudo guardar. Intente de nuevo.') }}>{previo ? 'Guardar cambios' : 'Dar de alta'}</Boton></footer>
      {baja && previo && (
        <Pregunta titulo={`¿Dar de baja a ${previo.nombre}?`} sub="Dejará de aparecer en los tickets, el reparto, las fases y la limpieza. Lo que ya ganó se conserva." si="Dar de baja" rojo cierra={() => setBaja(false)}
          hacer={async () => { await darDeBajaBarbero(previo.id, ultimo); await refrescarCaja().catch(() => undefined); atras(); avisa(`${previo.nombre} se dio de baja`) }}>
          <p className="nv-campo-t">Su último día de trabajo</p>
          <div className="nv-cuatro nv-mitad">{[currentDate, masDias(currentDate, -1)].map((k) => <Chip key={k} on={ultimo === k} onClick={() => setUltimo(k)}>{dicho(k, currentDate)}</Chip>)}</div>
        </Pregunta>
      )}
    </div>
  )
}

export const Limpieza: React.FC = () => {
  const { currentDate, equipo } = usePos()
  const turnos = useMemo(() => getCleaningRotationWeeks(currentDate, 4, (k) => fasesDelDia(k).map((x) => x.id)).flatMap((s) => [
    { fecha: s.mondayDate, quienes: s.monday }, { fecha: s.thursdayDate, quienes: [s.thursday] },
  ]).filter((x) => x.fecha >= currentDate),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- el equipo llega con la caja y cambia el rol
  [currentDate, equipo])
  return (
    <div className="nv-pan">
      <Cabeza titulo="Limpieza" />
      <main className="nv-aire nv-limpieza">
        {turnos.map((x, i) => (
          <section key={x.fecha} className={`nv-aseo ${i ? '' : 'nv-aseo-on'}`}>
            <header><Dia k={x.fecha} negro={!i} l={64} /><span className="nv-texto"><b>{x.fecha <= masDias(currentDate, 1) ? dicho(x.fecha, currentDate) : larga(x.fecha).split(' ')[0]}</b><small>{corta(x.fecha)}</small></span>{!i && <Img n="limpieza" l={76} />}</header>
            {x.quienes.map((q) => (
              <article key={q.barber}>
                <Busto gerente={barbero(q.barber)?.gerente} l={48} />
                <div><h3>{nombreBarbero(q.barber)}</h3><ul>{q.tasks.map((t) => <li key={t}>{t.replace(/\.$/, '')}</li>)}</ul></div>
              </article>
            ))}
          </section>
        ))}
      </main>
    </div>
  )
}
