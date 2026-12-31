import React, { useMemo, useState } from 'react'
import { usePos } from '../context/PosContext'
import { calculateTicketTotal } from '../utils/calculations'
import { barbero, nombreBarbero } from '../utils/equipo'
import { Busto, Cabeza, Cargando, Chip, Cifra, Falla, Fila, Img, Par, Redondo, Texto, Vacio, useNav } from './base'
import { HojaFechas, type Opcion } from './calendario'
import { Dias, Horas } from './tiempo'
import {
  PLURAL, SERVICIOS, barrasDe, enOrden, finDeMes, larga, lunesDe, masDias, masMeses, pesos, queSeHizo, registrosDe, textoRango,
} from './reglas'

/** Lo que se le entrega a cada barbero, hoy o cualquier otro día. */
export const Caja: React.FC = () => {
  const { records, retardos, currentDate: hoy } = usePos()
  const [elegido, setElegido] = useState('')
  const dia = elegido || hoy
  const { resumen: s } = useMemo(() => registrosDe(records, retardos || [], dia, dia), [records, retardos, dia])
  const barberos = enOrden(Object.values(s.barbers), (x) => x.barber)
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Caja</h1></header>
      <Dias dia={dia} hoy={hoy} elige={setElegido} />
      <main className="nv-con-nav nv-reparto">
        <Cifra rotulo={dia === hoy ? 'Por repartir hoy' : larga(dia)} monto={retardos ? pesos(s.barberPayout) : '\u00a0'} n="caja" l={88}>
          {retardos ? <>UMBRA <strong>{pesos(s.managerGrossUtility)}</strong></> : '\u00a0'}
        </Cifra>
        {/* Sin los retardos el pago saldría de más: mejor esperar a tenerlos. */}
        {!retardos ? <Cargando filas={3} /> : barberos.length ? (
          <div className="nv-pagos">
            {barberos.map((x) => {
              const gerente = barbero(x.barber)?.gerente
              return (
                <article key={x.barber} className={`nv-pago ${gerente ? 'nv-gerente' : ''}`}>
                  <div className="nv-pago-f"><Busto gerente={gerente} l={122} /></div>
                  <div className="nv-pago-d">
                    <header>
                      <Texto a={nombreBarbero(x.barber)} b={gerente && <span className="nv-cargo">Gerente</span>} />
                      <p><b className={x.netEarnings < 0 ? 'nv-m-mal' : ''}>{pesos(x.netEarnings)}</b><small>Se le entrega</small></p>
                    </header>
                    <dl>
                      <div><dt>Generó</dt><dd>{pesos(x.grossEarnings)}</dd></div>
                      <div><dt>UMBRA</dt><dd>{pesos(x.deductions)}</dd></div>
                      <div><dt>Retardo</dt><dd className={x.lateDeductions ? 'nv-m-mal' : ''}>{x.lateDeductions ? pesos(x.lateDeductions) : 'No'}</dd></div>
                    </dl>
                  </div>
                </article>
              )
            })}
          </div>
        ) : <Vacio titulo="Sin movimientos">Ese día no hubo visitas ni ventas.</Vacio>}
      </main>
    </div>
  )
}

/** Los tickets de un día. Los totales viven en Caja y en Dashboard. */
export const Registros: React.FC<{ fecha?: string }> = ({ fecha }) => {
  const { records, currentDate: hoy } = usePos()
  const { ir } = useNav()
  const [elegido, setElegido] = useState(fecha || '')
  const dia = elegido || hoy
  const tickets = useMemo(() => (
    [...(records[dia]?.tickets || [])].sort((x, y) => Date.parse(y.appointmentStart || y.timestamp || '') - Date.parse(x.appointmentStart || x.timestamp || ''))
  ), [records, dia])
  return (
    <div className="nv-pan">
      <Cabeza titulo="Registros"><Redondo i="mas" e="Agregar un ticket a este día" onClick={() => ir({ s: 'ticket', fecha: dia })} /></Cabeza>
      <Dias dia={dia} hoy={hoy} elige={setElegido} />
      <main className="nv-aire">
        <div className="nv-dia"><h2>{larga(dia)}</h2></div>
        {tickets.length ? (
          <Horas lista={tickets} cuando={(t) => t.appointmentStart || t.timestamp} fila={(t, minuto) => (
            <button key={t.id} type="button" className="nv-renglon" onClick={() => ir(t.appointmentId ? { s: 'cita', id: Number(t.appointmentId) } : { s: 'ticket', fecha: dia, ticket: t })}>
              {minuto}
              <Texto a={t.clientName?.trim() || (t.items?.length ? 'Cliente sin cita' : 'Venta de producto')} b={queSeHizo(t)} />
              <b>{pesos(calculateTicketTotal(t, dia))}</b>
            </button>
          )} />
        ) : <Vacio titulo="Sin registros">Ese día no se registraron visitas.</Vacio>}
      </main>
    </div>
  )
}

const Fechas: React.FC<{ opciones: Opcion[]; a: string; b: string; cambia: (a: string, b: string) => void }> = ({ opciones, a, b, cambia }) => {
  const { currentDate } = usePos()
  const [abierto, setAbierto] = useState(false)
  const propio = !opciones.some(([, x, y]) => x === a && y === b)
  return (
    <div className="nv-fechas">
      <div className="nv-chips">{opciones.map(([t, x, y]) => <Chip key={t} on={x === a && y === b} onClick={() => cambia(x, y)}>{t}</Chip>)}</div>
      <Redondo i="calendario" e="Elegir fechas en el calendario" negro={propio} onClick={() => setAbierto(true)} />
      {abierto && <HojaFechas a={a} b={b} hoy={currentDate} cierra={() => setAbierto(false)} elige={cambia} />}
    </div>
  )
}

export const Dashboard: React.FC = () => {
  const { records, retardos, currentDate: hoy } = usePos()
  const { ir } = useNav()
  const mes = hoy.slice(0, 7)
  const previo = masMeses(mes, -1)
  const lunes = lunesDe(hoy)
  const [{ a, b }, setR] = useState({ a: `${mes}-01`, b: hoy })
  const r = useMemo(() => registrosDe(records, retardos || [], a, b), [records, retardos, a, b])
  const s = r.resumen
  const { titulo, barras } = useMemo(() => barrasDe(r.dias, a, b), [r, a, b])
  const tope = Math.max(1, ...barras.map((x) => x.valor))
  const dias = [...r.dias].reverse().filter((d) => d.tickets || d.ventas)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Dashboard" />
      <Fechas a={a} b={b} cambia={(x, y) => setR({ a: x, b: y })} opciones={[['Este mes', `${mes}-01`, hoy], ['Mes pasado', `${previo}-01`, finDeMes(previo)], ['Esta semana', lunes, hoy], ['Semana pasada', masDias(lunes, -7), masDias(lunes, -1)]]} />
      <main className="nv-aire nv-tablero">
        <section className="nv-panel">
          <p>Utilidad neta</p><b className={s.ownerUtility < 0 ? 'nv-m-mal' : ''}>{pesos(s.ownerUtility)}</b><p>{textoRango(a, b)}</p>
          <h2>{titulo}</h2>
          <div className="nv-barras" role="img" aria-label={barras.map((x) => `${x.etiqueta}: ${pesos(x.valor)}`).join(', ')}>
            {barras.map((x, i) => <div key={x.a} title={`${textoRango(x.a, x.b)}: ${pesos(x.valor)}`}><i style={{ height: Math.max(4, Math.round((x.valor / tope) * 112)) }} className={i === barras.length - 1 ? 'nv-on' : ''} /><span>{x.etiqueta}</span></div>)}
          </div>
        </section>
        <section className="nv-tarjeta nv-sep nv-cuadre">
          <Par a="Ventas" b={pesos(s.totalIncome)} />
          <Par a="Pago a barberos" b={pesos(-s.barberPayout)} />
          <Par a="Gastos" b={pesos(-s.expenses)} />
          <Par fuerte a="Utilidad neta" b={pesos(s.ownerUtility)} />
        </section>
        <section>
          <h2 className="nv-h3">Servicios y productos</h2>
          <div className="nv-cuentas">
            {[...SERVICIOS, 'polvo'].map((x) => <div key={x} className={r.cuenta[x] ? '' : 'nv-cero'}><Img n={x === 'polvo' ? 'polvo' : `s_${x}`} l={54} /><b>{r.cuenta[x]}</b><span>{PLURAL[x][r.cuenta[x] === 1 ? 0 : 1]}</span></div>)}
          </div>
        </section>
        <section>
          <h2 className="nv-h3">Barberos</h2>
          <div className="nv-tarjeta">
            {enOrden(Object.values(s.barbers), (x) => x.barber).map((x) => <Fila key={x.barber}><Busto gerente={barbero(x.barber)?.gerente} l={44} /><Texto a={nombreBarbero(x.barber)} b={<>Generó {pesos(x.umbraGenerated)} para UMBRA{x.lateDeductions > 0 && <><br />Retardos {pesos(-x.lateDeductions)}</>}</>} /><b>{pesos(x.netEarnings)}</b></Fila>)}
          </div>
        </section>
        <section>
          <h2 className="nv-h3">Ventas</h2>
          <div className="nv-tarjeta">
            <Par a="Servicios" b={pesos(s.serviceRevenue)} />
            <Par a="Productos" b={pesos(s.productRevenue)} />
            <Par a="Propinas" b={pesos(s.tips)} />
            <Par a="Tickets" b={s.ticketCount.toLocaleString('en-US')} />
            <Par a="Venta promedio" b={pesos(s.averageTicket)} />
          </div>
        </section>
        {dias.length > 0 && (
          <section className="nv-por-dia">
            <h2 className="nv-h3">Por día</h2>
            <div className="nv-tarjeta">
              {dias.map((d) => <Fila key={d.fecha} onClick={() => ir({ s: 'registros', fecha: d.fecha })}><Texto a={larga(d.fecha)} b={`${d.tickets} ${d.tickets === 1 ? 'ticket' : 'tickets'}, UMBRA ${pesos(d.umbra)}`} /><b>{pesos(d.ventas)}</b></Fila>)}
            </div>
          </section>
        )}
        <Falla>{retardos ? '' : 'No se pudieron cargar los retardos: los pagos pueden salir de más.'}</Falla>
      </main>
    </div>
  )
}
