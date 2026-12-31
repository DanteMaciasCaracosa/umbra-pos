import React, { useMemo, useState } from 'react'
import { usePos } from '../context/PosContext'
import { calculateTicketTotal } from '../utils/calculations'
import { getExpenseDisplayName } from '../utils/expenseDisplay'
import { Boton, Cabeza, Chip, Fila, Hoja, Img, Par, Redondo, Texto, Vacio, useNav } from './base'
import { HojaFechas } from './calendario'
import {
  PLURAL, SERVICIOS, barrasDe, corta, dicho, enOrden, finDeMes, hora, larga, lunesDe, masDias, masMeses, pesos, queSeHizo, registrosDe, textoRango,
} from './reglas'

type Opcion = [string, string, string]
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
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export const Registros: React.FC<{ a?: string; b?: string }> = ({ a: ia, b: ib }) => {
  const { records, retardos, currentDate: hoy } = usePos()
  const { ir } = useNav()
  const [{ a, b }, setR] = useState({ a: ia || hoy, b: ib || ia || hoy })
  const [agrega, setAgrega] = useState(false)
  const cambia = (x: string, y: string) => setR({ a: x, b: y })
  const r = useMemo(() => registrosDe(records, retardos || [], a, b), [records, retardos, a, b])
  const uno = a === b
  const s = r.resumen
  const tickets = uno ? [...r.tickets].sort((x, y) => Date.parse(y.timestamp || '') - Date.parse(x.timestamp || '')) : []
  const hay = s.ticketCount > 0 || r.gastos.length > 0
  const barberos = enOrden(Object.values(s.barbers), (x) => x.barber)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Registros">{uno && a <= hoy && <Redondo i="mas" e="Agregar a este día" onClick={() => setAgrega(true)} />}</Cabeza>
      <Fechas a={a} b={b} cambia={cambia} opciones={[['Hoy', hoy, hoy], ['Ayer', masDias(hoy, -1), masDias(hoy, -1)], ['Semana', lunesDe(hoy), hoy], ['Mes', `${hoy.slice(0, 7)}-01`, hoy]].filter(([, x, y], i, l) => l.findIndex(([, p, q]) => p === x && q === y) === i) as Opcion[]} />
      <main className="nv-aire">
        <section className="nv-gran">
          <p>{textoRango(a, b)}</p><b>{pesos(s.totalIncome)}</b><span>{plural(s.ticketCount, 'ticket', 'tickets')}</span>
          {uno && a === hoy && <small>El día se cierra solo a medianoche.</small>}
        </section>
        {!hay && <Vacio titulo="Sin registros">No hubo visitas en estas fechas.</Vacio>}
        {s.ticketCount > 0 && (
          <div className="nv-cuentas">
            {[...SERVICIOS, 'polvo'].map((x) => <div key={x} className={r.cuenta[x] ? '' : 'nv-cero'}><Img n={x === 'polvo' ? 'polvo' : `s_${x}`} l={54} /><b>{r.cuenta[x]}</b><span>{PLURAL[x][r.cuenta[x] === 1 ? 0 : 1]}</span></div>)}
          </div>
        )}
        {hay && (
          <>
            <h2 className="nv-h3">Ganancias</h2>
            <div className="nv-tarjeta">
              {barberos.map((x) => <Par key={x.barber} a={<>{x.barber}{x.lateDeductions > 0 && <small>Retardo {pesos(-x.lateDeductions)}</small>}</>} b={pesos(x.netEarnings)} />)}
              <Par fuerte a="UMBRA" b={pesos(s.managerGrossUtility)} />
            </div>
          </>
        )}
        {r.gastos.length > 0 && (
          <>
            <h2 className="nv-h3"><span>Gastos</span><span>{pesos(-s.expenses)}</span></h2>
            <div className="nv-tarjeta">
              {[...r.gastos].reverse().map((x) => <Fila key={x.id} clase="nv-fila-b" onClick={() => ir({ s: 'gasto', fecha: x.date, gasto: x })}><Texto a={getExpenseDisplayName(x)} b={uno ? hora(x.timestamp) : corta(x.date)} /><b>{pesos(-x.amount)}</b></Fila>)}
            </div>
          </>
        )}
        {!uno && r.dias.length > 0 && (
          <>
            <h2 className="nv-h3">Por día</h2>
            <div className="nv-tarjeta">
              {[...r.dias].reverse().filter((d) => d.tickets || d.ventas).map((d) => <Fila key={d.fecha} onClick={() => ir({ s: 'registros', a: d.fecha })}><Texto a={larga(d.fecha)} b={`${plural(d.tickets, 'ticket', 'tickets')}, UMBRA ${pesos(d.umbra)}`} /><b>{pesos(d.ventas)}</b></Fila>)}
            </div>
          </>
        )}
        {tickets.length > 0 && (
          <>
            <h2 className="nv-h3">Tickets</h2>
            <div className="nv-tarjeta">
              {tickets.map((t) => (
                <Fila key={t.id} onClick={() => ir(t.appointmentId ? { s: 'cita', id: Number(t.appointmentId) } : { s: 'ticket', fecha: a, ticket: t })}>
                  <span className="nv-hr nv-gris-t">{hora(t.appointmentStart || t.timestamp)}</span>
                  <Texto a={t.clientName?.trim() || (t.items?.length ? 'Cliente sin cita' : 'Venta de producto')} b={queSeHizo(t)} />
                  <b>{pesos(calculateTicketTotal(t, a))}</b>
                </Fila>
              ))}
            </div>
          </>
        )}
      </main>
      {agrega && (
        <Hoja titulo="Agregar" sub={dicho(a, hoy)} cierra={() => setAgrega(false)}>
          <div className="nv-pila">
            <Boton onClick={() => { setAgrega(false); ir({ s: 'ticket', fecha: a }) }}>Ticket</Boton>
            <Boton tipo="gris" onClick={() => { setAgrega(false); ir({ s: 'gasto', fecha: a }) }}>Gasto</Boton>
          </div>
        </Hoja>
      )}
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
  return (
    <div className="nv-pan">
      <Cabeza titulo="Dashboard" />
      <Fechas a={a} b={b} cambia={(x, y) => setR({ a: x, b: y })} opciones={[['Este mes', `${mes}-01`, hoy], ['Mes pasado', `${previo}-01`, finDeMes(previo)], ['Esta semana', lunes, hoy], ['Semana pasada', masDias(lunes, -7), masDias(lunes, -1)]]} />
      <main className="nv-aire">
        <section className="nv-panel">
          <p>Utilidad neta</p><b className={s.ownerUtility < 0 ? 'nv-m-mal' : ''}>{pesos(s.ownerUtility)}</b><p>{textoRango(a, b)}</p>
          <h2>{titulo}</h2>
          <div className="nv-barras" role="img" aria-label={barras.map((x) => `${x.etiqueta}: ${pesos(x.valor)}`).join(', ')}>
            {barras.map((x, i) => <div key={x.a} title={`${textoRango(x.a, x.b)}: ${pesos(x.valor)}`}><i style={{ height: Math.max(4, Math.round((x.valor / tope) * 112)) }} className={i === barras.length - 1 ? 'nv-on' : ''} /><span>{x.etiqueta}</span></div>)}
          </div>
        </section>
        <div className="nv-tarjeta nv-sep">
          <Par a="Ventas" b={pesos(s.totalIncome)} />
          <Par a="Pago a barberos" b={pesos(-s.barberPayout)} />
          <Par a="Gastos" b={pesos(-s.expenses)} />
          <Par fuerte a="Utilidad neta" b={pesos(s.ownerUtility)} />
        </div>
        <h2 className="nv-h3">Ventas</h2>
        <div className="nv-tarjeta">
          <Par a="Servicios" b={pesos(s.serviceRevenue)} />
          <Par a="Productos" b={pesos(s.productRevenue)} />
          <Par a="Propinas" b={pesos(s.tips)} />
          <Par a="Tickets" b={s.ticketCount.toLocaleString('en-US')} />
          <Par a="Venta promedio" b={pesos(s.averageTicket)} />
        </div>
        <h2 className="nv-h3">Generado para UMBRA</h2>
        <div className="nv-tarjeta">
          {enOrden(Object.values(s.barbers), (x) => x.barber).map((x) => <Fila key={x.barber}><Texto a={x.barber} b={<>Se le pagó {pesos(x.netEarnings)}{x.lateDeductions > 0 && <><br />Retardos {pesos(-x.lateDeductions)}</>}</>} /><b>{pesos(x.umbraGenerated)}</b></Fila>)}
        </div>
        <Boton tipo="gris" className="nv-sep" onClick={() => ir({ s: 'registros', a, b })}>Ver registros por día</Boton>
      </main>
    </div>
  )
}
