import React, { useEffect, useMemo, useState } from 'react'
import type { Barbero as DatosDeBarbero, BarberId, RetardoBarbero } from '../types'
import { usePos } from '../context/PosContext'
import { esAdmin } from '../utils/adminAuth'
import { canViewRecordDate } from '../utils/historyAccess'
import {
  agregarBarbero, corregirRetardo, darDeAltaBarbero, darDeBajaBarbero, deshacerRetardo, editarBarbero, previsualizarRetardo, registrarRetardo, type RetardoPreview,
} from '../utils/adminApi'
import { atiende, barbero, conservaDe, fasesDelDia, nombreBarbero } from '../utils/equipo'
import {
  Boton, Buscador, Busto, Cabeza, Chip, Falla, Fila, Hoja, Img, Interruptor, Par, Pregunta, Redondo, Texto, Vacio, imagen, useAccion, useNav,
} from './base'
import { Mes } from './calendario'
import { Icono } from './iconos'
import { Dia } from './tiempo'
import { PAISES_EN_ORDEN, POR_RENGLON, RENGLONES, paisDe, type Pais } from './paises'
import {
  coincide, corta, cubrirLimpieza, dicho, enLista, digitos, horaTexto, larga, masDias, mayuscula, mesLargo, pesos, repartoLimpieza, telefonoCorto, faltanEnLimpieza, turnosDeLimpieza,
} from './reglas'

const ahoraMexico = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())
/** Hora de 12 con a.m. y p.m., igual en cualquier teléfono. */
const HoraDoce: React.FC<{ v: string; cambia: (hhmm: string) => void }> = ({ v, cambia }) => {
  const [h, m] = v.split(':').map(Number)
  const tarde = h >= 12
  const pon = (doce: number, min: number, pm: boolean) => cambia(`${String((doce % 12) + (pm ? 12 : 0)).padStart(2, '0')}:${String(min).padStart(2, '0')}`)
  return (
    <div className="nv-doce">
      <select aria-label="Hora" value={h % 12 || 12} onChange={(e) => pon(Number(e.target.value), m, tarde)}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
      <b>:</b>
      <select aria-label="Minutos" value={m} onChange={(e) => pon(h % 12, Number(e.target.value), tarde)}>{Array.from({ length: 60 }, (_, i) => <option key={i} value={i}>{String(i).padStart(2, '0')}</option>)}</select>
      <div>{[false, true].map((pm) => <Chip key={String(pm)} on={tarde === pm} onClick={() => pon(h % 12, m, pm)}>{pm ? 'p.m.' : 'a.m.'}</Chip>)}</div>
    </div>
  )
}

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
      <p className="nv-campo-t nv-campo-s">Hora de llegada</p>
      <HoraDoce v={llego} cambia={setLlego} />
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

/** Los retardos de todos, del más nuevo al más viejo, con lo descontado cada mes. */
export const Retardos: React.FC = () => {
  const { retardos, refrescarCaja, currentDate } = usePos()
  // El gerente ve hoy y los siete días anteriores.
  const admin = esAdmin()
  const { avisa } = useNav()
  const [elegido, setElegido] = useState<RetardoBarbero | null>(null)
  const [modo, setModo] = useState<'' | 'nuevo' | 'editar' | 'anular'>('')
  const meses = useMemo(() => {
    const l: Array<{ mes: string; total: number; lista: RetardoBarbero[] }> = []
    for (const x of (retardos || []).filter((y) => canViewRecordDate(y.attendanceDate, admin, currentDate)).sort((p, q) => q.attendanceDate.localeCompare(p.attendanceDate) || q.id - p.id)) {
      if (l[l.length - 1]?.mes !== x.attendanceDate.slice(0, 7)) l.push({ mes: x.attendanceDate.slice(0, 7), total: 0, lista: [] })
      l[l.length - 1].lista.push(x)
      if (!x.voidedAt) l[l.length - 1].total += x.deductionAmount
    }
    return l
  }, [retardos, admin, currentDate])
  const cierra = () => { setElegido(null); setModo('') }
  const quien = elegido ? nombreBarbero(elegido.barberId) : ''
  return (
    <div className="nv-pan">
      <Cabeza titulo="Retardos" />
      <main className="nv-aire nv-retardos">
        {!meses.length ? <Vacio titulo={retardos ? 'Sin retardos' : 'No se pudieron cargar los retardos'}>{retardos ? admin ? 'Los retardos que registre aparecerán aquí.' : 'Se muestran hoy y los 7 días anteriores.' : 'Revise su conexión e intente de nuevo.'}</Vacio> : meses.map((m) => (
          <section key={m.mes}>
            <h2 className="nv-h3">{mesLargo(m.mes)}<small>{pesos(m.total)} descontados</small></h2>
            <div className="nv-tarjeta">
              {m.lista.map((x) => (
                <Fila key={x.id} onClick={() => setElegido(x)} clase={x.voidedAt ? 'nv-anulado' : ''}>
                  <Dia k={x.attendanceDate} />
                  <Texto a={nombreBarbero(x.barberId)} b={x.voidedAt ? 'Anulado' : `Llegó a las ${horaTexto(x.arrivalTime)}`} /><b>{pesos(x.deductionAmount)}</b>
                </Fila>
              ))}
            </div>
          </section>
        ))}
      </main>
      <footer className="nv-pie"><Boton onClick={() => setModo('nuevo')}>Registrar retardo</Boton></footer>
      {modo === 'nuevo' && <Retardo cierra={cierra} />}
      {elegido && !modo && (
        <Hoja titulo={quien} sub={`${larga(elegido.attendanceDate)}, llegó a las ${horaTexto(elegido.arrivalTime)}`} cierra={cierra}>
          <div className="nv-tarjeta nv-abajo">
            <Par a="Descuento" b={pesos(elegido.deductionAmount)} /><Par a="Registró" b={mayuscula(elegido.registeredBy === 'admin' ? 'administrador' : 'gerente')} />
            {(elegido.editHistory || []).map((x, i) => <Par key={i} a="Antes" b={`${horaTexto(x.previous.arrivalTime)}, ${pesos(x.previous.deductionAmount)}`} />)}
          </div>
          {elegido.voidedAt ? <p className="nv-hoja-s">Este retardo está anulado.</p> : <div className="nv-pila"><Boton onClick={() => setModo('editar')}>Corregir la hora</Boton><Boton tipo="texto-rojo" onClick={() => setModo('anular')}>Anular retardo</Boton></div>}
        </Hoja>
      )}
      {elegido && modo === 'editar' && <Retardo previo={elegido} cierra={cierra} />}
      {elegido && modo === 'anular' && (
        <Pregunta titulo="¿Anular el retardo?" sub={`${quien} recupera ${pesos(elegido.deductionAmount)} en su pago de ese día.`} si="Anular retardo" rojo cierra={cierra}
          hacer={async () => { await deshacerRetardo(elegido.id); await refrescarCaja().catch(() => undefined); avisa('Retardo anulado') }} />
      )}
    </div>
  )
}

const ultimoDe = (x: DatosDeBarbero) => x.periodos[x.periodos.length - 1]
export const Barberos: React.FC = () => {
  const { currentDate, equipo, refrescarCaja } = usePos()
  const { ir, avisa } = useNav()
  const [regresa, setRegresa] = useState<DatosDeBarbero | null>(null)
  const activos = fasesDelDia(currentDate)
  const fuera = (equipo || []).filter((x) => x.periodos.length > 0 && !atiende(x, currentDate))
  return (
    <div className="nv-pan">
      <Cabeza titulo="Barberos" />
      <main className="nv-aire">
        <div className="nv-equipo">
          {activos.map((x) => {
            const { hasta } = ultimoDe(x)
            return (
              // Sin la lista del servidor no hay nada que editar: se muestra el equipo y ya.
              <button key={x.id} type="button" disabled={!equipo} onClick={() => ir({ s: 'barbero', id: x.id })}>
                <span className={`nv-foto ${x.gerente ? 'nv-gerente' : ''}`}><Busto gerente={x.gerente} l={76} /></span>
                <span className="nv-texto"><b>{x.nombre}</b>{x.gerente && <small className="nv-cargo">Gerente</small>}{hasta && <small className="nv-m-aviso">{hasta === currentDate ? 'Hoy es su último día' : `Trabaja hasta el ${corta(hasta)}`}</small>}</span>
                <span className="nv-parte"><b>{conservaDe(x.id, currentDate)}{'\u00a0'}%</b><small>recibe</small></span>
                {equipo && <Icono n="sigue" t={16} color="#b5b5b5" />}
              </button>
            )
          })}
        </div>
        {fuera.length > 0 && (
          <>
            <h2 className="nv-h3">Ya no trabajan</h2>
            <div className="nv-tarjeta">{fuera.map((x) => <Fila key={x.id} onClick={() => setRegresa(x)}><Texto a={x.nombre} b={`Hasta el ${corta(ultimoDe(x).hasta || currentDate)}`} /></Fila>)}</div>
          </>
        )}
      </main>
      {equipo && <footer className="nv-pie"><Boton onClick={() => ir({ s: 'barbero' })}>Agregar barbero</Boton></footer>}
      {regresa && (
        <Pregunta titulo={`¿${regresa.nombre} vuelve a trabajar?`} sub="Desde hoy aparecerá en los tickets, el reparto, las fases y la limpieza." si="Dar de alta" cierra={() => setRegresa(null)}
          hacer={async () => { await darDeAltaBarbero(regresa.id); await refrescarCaja(); avisa(`${regresa.nombre} está de alta`) }} />
      )}
    </div>
  )
}

const Bandera: React.FC<{ p: Pais; l?: number }> = ({ p, l = 30 }) => (
  <i className="nv-bandera" aria-hidden="true" style={{ width: l, height: l * .75, backgroundImage: `url(${imagen('banderas')})`, backgroundSize: `${POR_RENGLON * l}px ${RENGLONES * l * .75}px`, backgroundPosition: `${-(p.lugar % POR_RENGLON) * l}px ${-Math.floor(p.lugar / POR_RENGLON) * l * .75}px` }} />
)
const HojaPaises: React.FC<{ elige: (p: Pais) => void; cierra: () => void }> = ({ elige, cierra }) => {
  const [texto, setTexto] = useState('')
  const n = digitos(texto)
  const lista = PAISES_EN_ORDEN.filter((p) => (n ? p.lada.startsWith(n) : coincide(p.nombre, texto)))
  return (
    <Hoja titulo="Seleccione el país" cierra={cierra}>
      <Buscador valor={texto} cambia={setTexto} pista="País o lada" />
      <div className="nv-paises">
        {lista.map((p) => <button key={p.id} type="button" onClick={() => { elige(p); cierra() }}><Bandera p={p} /><b>{p.nombre}</b><span>+{p.lada}</span></button>)}
        {!lista.length && <p className="nv-esp-n">Ningún país con ese nombre o lada.</p>}
      </div>
    </Hoja>
  )
}
/** Lo guardado con país trae la lada; sin país son los 10 números de México. */
const separa = (x?: DatosDeBarbero): { pais: Pais; numero: string } => {
  const pais = paisDe(x?.pais)
  const d = digitos(x?.telefono || '')
  return { pais, numero: x?.pais ? d.slice(pais.lada.length) : d.slice(-10) }
}
const aLaVista = (numero: string) => (numero.length === 10 ? telefonoCorto(numero) : numero)

const Baja: React.FC<{ x: DatosDeBarbero; cierra: () => void }> = ({ x, cierra }) => {
  const { currentDate, refrescarCaja } = usePos()
  const { atras, avisa } = useNav()
  const [hoy, setHoy] = useState(true)
  const [ultimo, setUltimo] = useState('')
  const [mes, setMes] = useState(currentDate.slice(0, 7))
  const siguen = fasesDelDia(hoy || !ultimo ? currentDate : masDias(ultimo, 1)).filter((y) => y.id !== x.id).map((y) => y.nombre)
  return (
    <Pregunta titulo={`¿Dar de baja a ${x.nombre}?`} sub={hoy ? 'Los registros ya hechos se quedan como están, con su nombre.' : ''} si={hoy ? 'Dar de baja hoy' : 'Programar la baja'} rojo falta={!hoy && !ultimo} cierra={cierra}
      hacer={async () => {
        await darDeBajaBarbero(x.id, hoy ? { ya: true } : { ultimoDia: ultimo })
        await refrescarCaja().catch(() => undefined)
        atras()
        avisa(hoy ? `${x.nombre} se dio de baja` : `Baja de ${x.nombre} programada`)
      }}>
      <div className="nv-cuatro nv-mitad"><Chip on={hoy} onClick={() => setHoy(true)}>Hoy</Chip><Chip on={!hoy} onClick={() => setHoy(false)}>Otro día</Chip></div>
      {hoy ? <p className="nv-baja-n">Deja de aparecer en cuanto confirme. Lo que hizo hoy se le paga.<br />{repartoLimpieza(siguen)}</p> : (
        <>
          <p className="nv-campo-t">Su último día de trabajo</p>
          <Mes mes={mes} cambiaMes={setMes} hoy={currentDate} a={ultimo} desde={currentDate} hasta={masDias(currentDate, 365)} elige={setUltimo} />
          <p className="nv-baja-n">{ultimo ? `Trabaja hasta el ${larga(ultimo).toLowerCase()}. Desde el ${larga(masDias(ultimo, 1)).toLowerCase()} ya no aparece.` : 'Elija el día en el calendario.'}{ultimo && <><br />{repartoLimpieza(siguen)}</>}</p>
        </>
      )}
    </Pregunta>
  )
}

/** Alta y edición de un barbero. Lo que ya ganó en otros días no cambia con nada de esto. */
export const Barbero: React.FC<{ id?: string }> = ({ id }) => {
  const { currentDate, refrescarCaja } = usePos()
  const { atras, avisa } = useNav()
  const previo = id ? barbero(id) : undefined
  const activos = fasesDelDia(currentDate)
  const lugar = activos.findIndex((x) => x.id === id) + 1
  const antes = separa(previo)
  const [nombre, setNombre] = useState(previo?.nombre || '')
  const [pais, setPais] = useState(antes.pais)
  const [telefono, setTelefono] = useState(aLaVista(antes.numero))
  const [gerente, setGerente] = useState(previo?.gerente || false)
  const [parte, setParte] = useState(String(previo ? conservaDe(previo.id, currentDate) : 60))
  const [fase, setFase] = useState(lugar)
  const [hoja, setHoja] = useState<'' | 'pais' | 'baja'>('')
  const { ocupado, error, haz } = useAccion()
  const cancela = useAccion()
  const conserva = Number(parte)
  const numero = digitos(telefono)
  const cabal = !numero || (pais.lada === '52' || pais.lada === '1' ? numero.length === 10 : numero.length >= 5 && numero.length + pais.lada.length <= 15)
  const bien = nombre.trim().length > 1 && parte !== '' && conserva <= 100 && cabal
  const cambio = !previo || nombre.trim() !== previo.nombre || numero !== antes.numero || (numero !== '' && pais.id !== antes.pais.id) || gerente !== previo.gerente || conserva !== conservaDe(previo.id, currentDate) || fase !== lugar
  const mueve5 = (n: number) => setParte(String(Math.max(0, Math.min(100, conserva + n))))
  const hasta = previo ? ultimoDe(previo)?.hasta : null
  const guardar = async () => {
    const datos = { nombre: nombre.trim(), telefono: numero && pais.lada + numero, pais: pais.id, gerente, conserva }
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
        <section className="nv-ficha-b"><span className={`nv-foto ${gerente ? 'nv-gerente' : ''}`}><Busto gerente={gerente} l={104} /></span><h2>{nombre.trim() || 'Nombre'}</h2>{gerente && <p className="nv-cargo">Gerente</p>}</section>
        <div className="nv-ajuste nv-porciento">
          <span className="nv-texto"><b>Recibe</b><small>{previo && conserva !== conservaDe(previo.id, currentDate) ? 'Cuenta desde hoy' : 'De cada servicio'}</small></span>
          <div className="nv-paso"><Redondo i="menos" t={18} e="Bajar 5 %" disabled={conserva <= 0} onClick={() => mueve5(-5)} /><label><input inputMode="numeric" value={parte} onChange={(e) => setParte(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Porcentaje que recibe" /><span>%</span></label><Redondo i="mas" t={18} e="Subir 5 %" disabled={conserva >= 100} onClick={() => mueve5(5)} /></div>
        </div>
        <div className="nv-forma">
          <label><span>Nombre</span><input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={30} autoComplete="off" autoCapitalize="words" className="nv-campo" /></label>
          <div>
            <span className="nv-campo-t">Teléfono</span>
            <div className="nv-lada">
              <button type="button" aria-label={`País: ${pais.nombre}, más ${pais.lada}. Cambiar`} onClick={() => setHoja('pais')}><Bandera p={pais} l={28} />+{pais.lada}<Icono n="sigue" t={13} color="#8a8a8a" /></button>
              <input type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value.replace(/[^\d ]/g, ''))} onBlur={() => setTelefono(aLaVista(numero))} maxLength={18} autoComplete="off" placeholder="Opcional" aria-label="Teléfono" />
            </div>
          </div>
        </div>
        <Interruptor on={gerente} cambia={setGerente}>Gerente</Interruptor>
        {previo && lugar > 0 && activos.length > 1 && (
          <div className="nv-ajuste"><b>Fase en la visita</b><div className="nv-chips-v">{activos.map((x, i) => <Chip key={x.id} on={fase === i + 1} onClick={() => setFase(i + 1)}>{i + 1}</Chip>)}</div></div>
        )}
        <Falla>{error || cancela.error}</Falla>
        {previo && hasta && lugar > 0 && (
          <div className="nv-programada"><p>Trabaja hasta el <b>{larga(hasta).toLowerCase()}</b></p><Boton tipo="gris" ocupado={cancela.ocupado} onClick={() => { void cancela.haz(async () => { await darDeAltaBarbero(previo.id); await refrescarCaja().catch(() => undefined); avisa('Baja cancelada') }) }}>Cancelar la baja</Boton></div>
        )}
      </main>
      <footer className="nv-pie"><Boton ocupado={ocupado} disabled={!bien || !cambio} onClick={() => { void haz(guardar, 'No se pudo guardar. Intente de nuevo.') }}>{previo ? 'Guardar cambios' : 'Dar de alta'}</Boton>{previo && lugar > 0 && activos.length > 1 && <Boton tipo="texto-rojo" onClick={() => setHoja('baja')}>{hasta ? 'Cambiar la fecha de baja' : 'Dar de baja'}</Boton>}</footer>
      {hoja === 'baja' && previo && <Baja x={previo} cierra={() => setHoja('')} />}
      {hoja === 'pais' && <HojaPaises elige={setPais} cierra={() => setHoja('')} />}
    </div>
  )
}

/** Toca los lunes y los jueves. Lo de hoy va arriba, aunque hoy no toque. */
export const Limpieza: React.FC = () => {
  const { currentDate: hoy, equipo, records, acomodarLimpieza } = usePos()
  const { ocupado, error, haz } = useAccion()
  const { avisa } = useNav()
  const fijos = records[hoy]?.barberSelectionDefault
  const acomodada = Boolean(records[hoy]?.limpiezaAcomodada)
  const faltan = useMemo(() => faltanEnLimpieza(hoy, fijos),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el equipo llega con la caja
    [hoy, equipo, fijos])
  const turnos = useMemo(() => turnosDeLimpieza(hoy, 4)
    .map((x) => (x.fecha === hoy && acomodada && faltan.length ? { ...x, quienes: cubrirLimpieza(x.quienes, fasesDelDia(hoy).map((y) => y.id), fijos || []) } : x)),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- el equipo llega con la caja y cambia el rol
  [hoy, equipo, fijos, acomodada, faltan])
  const cambia = (acomodar: boolean) => { void haz(async () => { await acomodarLimpieza(hoy, acomodar); avisa(acomodar ? 'Limpieza acomodada' : 'Limpieza como estaba') }, 'No se pudo cambiar la limpieza.') }
  const toca = turnos[0]?.fecha === hoy
  return (
    <div className="nv-pan">
      <Cabeza titulo="Limpieza" />
      <main className="nv-aire nv-limpieza">
        {!toca && (
          <section className="nv-aseo nv-aseo-on nv-aseo-no">
            <header><span className="nv-texto"><small>Hoy, {larga(hoy).toLowerCase()}</small><b>No toca limpieza</b><small>Se hace los lunes y los jueves</small></span><Img n="limpieza" l={76} /></header>
          </section>
        )}
        {turnos.map((x) => {
          const on = x.fecha === hoy
          return (
            <section key={x.fecha} className={`nv-aseo ${on ? 'nv-aseo-on' : ''}`}>
              <header><span className="nv-texto"><b>{on || x.fecha === masDias(hoy, 1) ? dicho(x.fecha, hoy) : larga(x.fecha).split(' ')[0]}</b><small>{on || x.fecha === masDias(hoy, 1) ? larga(x.fecha) : corta(x.fecha)}</small></span>{on && <Img n="limpieza" l={76} />}</header>
              {x.quienes.map((q) => (
                <article key={q.barber}>
                  <Busto gerente={barbero(q.barber)?.gerente} l={48} />
                  <div><h3>{nombreBarbero(q.barber)}</h3>{q.por && <small>Cubre a {nombreBarbero(q.por)}</small>}{on && faltan.includes(q.barber) && <small>Ya no está hoy</small>}<ul>{q.tasks.map((t) => <li key={t}>{t.replace(/\.$/, '')}</li>)}</ul></div>
                </article>
              ))}
              {on && faltan.length > 0 && (
                <>
                  <Falla>{error}</Falla>
                  <Boton tipo={acomodada ? 'gris' : undefined} ocupado={ocupado} onClick={() => cambia(!acomodada)}>
                    {acomodada ? 'Dejar como estaba' : `Acomodar sin ${enLista(faltan.map(nombreBarbero))}`}
                  </Boton>
                </>
              )}
            </section>
          )
        })}
      </main>
    </div>
  )
}
