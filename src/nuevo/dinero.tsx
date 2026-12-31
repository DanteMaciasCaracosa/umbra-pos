import React, { useMemo, useState } from 'react'
import type { Expense } from '../types'
import { usePos } from '../context/PosContext'
import { calculateTicketTotal, type BarberGanancia } from '../utils/calculations'
import { barbero, nombreBarbero } from '../utils/equipo'
import { Busto, Cabeza, Cargando, Falla, Fila, Img, Par, Pliegue, Redondo, Texto, Vacio, useNav } from './base'
import { useRango } from './calendario'
import { Dias } from './tiempo'
import { DetalleGasto, RenglonGasto } from './venta'
import { PLURAL, SERVICIOS, barrasDe, enOrden, gastosDe, hora, larga, pesos, queSeHizo, registrosDe, textoRango } from './reglas'

const TONOS = ['#000', '#777', '#b4b4b4', '#4d4d4d', '#949494']
const TONO_GERENTE = '#1f7a45'
const TONO_UMBRA = '#e4e4e4'
/** El dinero del día en un anillo: lo de cada barbero y lo de UMBRA. */
const Anillo: React.FC<{ partes: Array<{ id: string; valor: number; tono: string }>; children: React.ReactNode }> = ({ partes, children }) => {
  const total = partes.reduce((n, x) => n + Math.max(0, x.valor), 0)
  const hueco = partes.filter((x) => x.valor > 0).length > 1 ? 1.1 : 0
  let va = 0
  return (
    <div className="nv-anillo">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="88" fill="none" stroke="#f0f0f0" strokeWidth="18" />
        {total > 0 && partes.filter((x) => x.valor > 0).map((x) => {
          const parte = (x.valor / total) * 100
          const inicio = va
          va += parte
          return <circle key={x.id} cx="100" cy="100" r="88" fill="none" stroke={x.tono} strokeWidth="18" pathLength={100} strokeDasharray={`${Math.max(.6, parte - hueco)} 100`} strokeDashoffset={-(inicio + hueco / 2)} transform="rotate(-90 100 100)" />
        })}
      </svg>
      <div>{children}</div>
    </div>
  )
}
/** Lo que se le entrega a cada barbero, hoy o cualquier otro día. */
export const Caja: React.FC = () => {
  const { records, retardos, currentDate: hoy } = usePos()
  const [elegido, setElegido] = useState('')
  const dia = elegido || hoy
  const { resumen: s } = useMemo(() => registrosDe(records, retardos || [], dia, dia), [records, retardos, dia])
  const barberos = enOrden(Object.values(s.barbers), (x) => x.barber)
  const tonos: Record<string, string> = {}
  let n = 0
  for (const x of barberos) tonos[x.barber] = barbero(x.barber)?.gerente ? TONO_GERENTE : TONOS[n++ % TONOS.length]
  const monto = pesos(s.barberPayout)
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Caja</h1></header>
      <Dias dia={dia} hoy={hoy} elige={setElegido} />
      <main className="nv-con-nav nv-reparto">
        {/* Sin los retardos el pago saldría de más: mejor esperar a tenerlos. */}
        {!retardos ? <Cargando filas={4} /> : barberos.length ? (
          <>
            <Anillo partes={[...barberos.map((x) => ({ id: x.barber, valor: x.netEarnings, tono: tonos[x.barber] })), { id: 'UMBRA', valor: s.managerGrossUtility, tono: TONO_UMBRA }]}>
              <p>Por repartir</p><b style={{ '--n': monto.length } as React.CSSProperties}>{monto}</b><small><i style={{ background: TONO_UMBRA }} />UMBRA <strong>{pesos(s.managerGrossUtility)}</strong></small>
            </Anillo>
            <div className="nv-reparte">
              {barberos.map((x) => {
                const gerente = barbero(x.barber)?.gerente
                return (
                  <article key={x.barber}>
                    <span className={`nv-foto ${gerente ? 'nv-gerente' : ''}`} style={{ '--tono': tonos[x.barber] } as React.CSSProperties}><Busto gerente={gerente} l={62} /></span>
                    <Texto a={nombreBarbero(x.barber)} b={gerente && <span className="nv-cargo">Gerente</span>} />
                    <p><b className={x.netEarnings < 0 ? 'nv-m-mal' : ''}>{pesos(x.netEarnings)}</b><small>Se le entrega</small></p>
                    <dl>
                      <div><dt>Generó</dt><dd>{pesos(x.grossEarnings)}</dd></div>
                      <div><dt>UMBRA</dt><dd>{pesos(x.deductions)}</dd></div>
                      <div><dt>Retardo</dt><dd className={x.lateDeductions ? 'nv-m-mal' : ''}>{x.lateDeductions ? pesos(x.lateDeductions) : 'No'}</dd></div>
                    </dl>
                  </article>
                )
              })}
            </div>
          </>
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
          <div className="nv-tarjeta nv-citas-l">
            {tickets.map((t) => (
              <button key={t.id} type="button" className="nv-renglon" onClick={() => ir(t.appointmentId ? { s: 'cita', id: Number(t.appointmentId) } : { s: 'ticket', fecha: dia, ticket: t })}>
                <time>{hora(t.appointmentStart || t.timestamp)}</time>
                <Texto a={t.clientName?.trim() || (t.items?.length ? 'Cliente sin cita' : 'Venta de producto')} b={queSeHizo(t)} />
                <b>{pesos(calculateTicketTotal(t, dia))}</b>
              </button>
            ))}
          </div>
        ) : <Vacio titulo="Sin registros">Ese día no se registraron visitas.</Vacio>}
      </main>
    </div>
  )
}

const DeBarbero: React.FC<{ x: BarberGanancia; monto: number; children: React.ReactNode }> = ({ x, monto, children }) => (
  <Fila><Busto gerente={barbero(x.barber)?.gerente} l={44} /><Texto a={nombreBarbero(x.barber)} b={children} /><b>{pesos(monto)}</b></Fila>
)
/** Todo contraído: cada sección dice su total y se abre al tocarla. */
export const Dashboard: React.FC = () => {
  const { records, retardos, currentDate: hoy } = usePos()
  const { ir } = useNav()
  const [gasto, setGasto] = useState<Expense | null>(null)
  const primero = useMemo(() => Object.keys(records).sort()[0] || '', [records])
  const { a, b, rotulo, boton } = useRango(hoy, primero, 'Ver resultados de')
  const r = useMemo(() => registrosDe(records, retardos || [], a, b), [records, retardos, a, b])
  const gastos = useMemo(() => gastosDe(records, a, b).flatMap((m) => m.lista), [records, a, b])
  const s = r.resumen
  const { titulo, barras } = useMemo(() => barrasDe(r.dias, a, b), [r, a, b])
  const tope = Math.max(1, ...barras.map((x) => x.valor))
  const dias = [...r.dias].reverse().filter((d) => d.tickets || d.ventas || d.gastos)
  const barberos = enOrden(Object.values(s.barbers), (x) => x.barber)
  const deServicios = barberos.reduce((n, x) => n + x.umbraGenerated, 0)
  const cuantos = Object.values(r.cuenta).reduce((n, x) => n + x, 0)
  return (
    <div className="nv-pan">
      <Cabeza titulo="Dashboard" />
      <main className="nv-aire nv-tablero">
        <div className="nv-dia nv-dia-c2"><h2>{rotulo}</h2>{boton}</div>
        <Falla>{retardos ? '' : 'No se pudieron cargar los retardos: los pagos pueden salir de más.'}</Falla>
        <div className="nv-pliegues">
          <Pliegue n="caja" titulo="Utilidad neta" valor={pesos(s.ownerUtility)} mal={s.ownerUtility < 0}>
            <Par a="Ventas" b={pesos(s.totalIncome)} />
            <Par a="Pago a barberos" b={pesos(-s.barberPayout)} />
            <Par a="Gastos" b={pesos(-s.expenses)} />
            <Par fuerte a="Utilidad neta" b={pesos(s.ownerUtility)} />
          </Pliegue>
          <Pliegue n="dashboard" titulo="Ventas" valor={pesos(s.totalIncome)}>
            <h3>{titulo}</h3>
            <div className="nv-barras" role="img" aria-label={barras.map((x) => `${x.etiqueta}: ${pesos(x.valor)}`).join(', ')}>
              {barras.map((x, i) => <div key={x.a} title={`${textoRango(x.a, x.b)}: ${pesos(x.valor)}`}><i style={{ height: Math.max(4, Math.round((x.valor / tope) * 112)) }} className={i === barras.length - 1 ? 'nv-on' : ''} /><span>{x.etiqueta}</span></div>)}
            </div>
            <Par a="Servicios" b={pesos(s.serviceRevenue)} />
            <Par a="Productos" b={pesos(s.productRevenue)} />
            <Par a="Propinas" b={pesos(s.tips)} />
            <Par a="Tickets" b={s.ticketCount.toLocaleString('en-US')} />
            <Par a="Venta promedio" b={pesos(s.averageTicket)} />
          </Pliegue>
          <Pliegue n="barberos" titulo="Pago a barberos" valor={pesos(s.barberPayout)}>
            {barberos.map((x) => <DeBarbero key={x.barber} x={x} monto={x.netEarnings}>Generó {pesos(x.grossEarnings)}<br />UMBRA {pesos(x.deductions)}{x.lateDeductions > 0 && <><br />Retardos {pesos(x.lateDeductions)}</>}</DeBarbero>)}
          </Pliegue>
          <Pliegue n="inicio" titulo="Generado para UMBRA" valor={pesos(s.managerGrossUtility)}>
            {barberos.map((x) => <DeBarbero key={x.barber} x={x} monto={x.umbraGenerated}>De servicios {pesos(x.deductions)}{x.lateDeductions > 0 && <><br />De retardos {pesos(x.lateDeductions)}</>}</DeBarbero>)}
            {Math.abs(s.managerGrossUtility - deServicios) > .004 && <Par a="Productos" b={pesos(s.managerGrossUtility - deServicios)} />}
          </Pliegue>
          <Pliegue n="gastos" titulo="Gastos" valor={pesos(s.expenses)}>
            {gastos.length ? gastos.map((x) => <RenglonGasto key={x.id} x={x} onClick={() => setGasto(x)} />) : <p className="nv-esp-n">Sin gastos en esas fechas.</p>}
          </Pliegue>
          <Pliegue n="s_corte" titulo="Servicios y productos" valor={cuantos.toLocaleString('en-US')}>
            <div className="nv-cuentas">
              {[...SERVICIOS, 'polvo'].map((x) => <div key={x} className={r.cuenta[x] ? '' : 'nv-cero'}><Img n={x === 'polvo' ? 'polvo' : `s_${x}`} l={54} /><b>{r.cuenta[x]}</b><span>{PLURAL[x][r.cuenta[x] === 1 ? 0 : 1]}</span></div>)}
            </div>
          </Pliegue>
          <Pliegue n="agenda" titulo="Por día" valor={`${dias.length} ${dias.length === 1 ? 'día' : 'días'}`}>
            {dias.length ? dias.map((d) => (
              <Fila key={d.fecha} onClick={() => ir({ s: 'registros', fecha: d.fecha })}><Texto a={larga(d.fecha)} b={<>{d.tickets} {d.tickets === 1 ? 'ticket' : 'tickets'}, UMBRA {pesos(d.umbra)}{d.gastos > 0 && <><br />Gastos {pesos(d.gastos)}</>}</>} /><b>{pesos(d.ventas)}</b></Fila>
            )) : <p className="nv-esp-n">Sin movimientos en esas fechas.</p>}
          </Pliegue>
        </div>
      </main>
      {gasto && <DetalleGasto gasto={gasto} cierra={() => setGasto(null)} />}
    </div>
  )
}
