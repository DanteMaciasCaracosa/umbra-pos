// Lo que solo usa el gerente. Puede ver y hacer lo mismo que con las pantallas anteriores: ni más ni menos.
import React, { useMemo, useState } from 'react'
import type { CitaAdmin, Ticket } from '../types'
import { CampoDinero } from '../components/CampoDinero'
import { usePos } from '../context/PosContext'
import { calculateTicketTotal, calculateTicketTotals, getTicketBarbers } from '../utils/calculations'
import { nombreBarbero } from '../utils/equipo'
import { createRecordId, montoATexto, montoTecleado } from '../utils/formatting'
import { MANAGER_HISTORY_DAYS_BACK, canViewRecordDate, getManagerHistoryStartDate } from '../utils/historyAccess'
import { calculateProductCost, calculateProductGrossMargin, createFixedProductLine, getProductQuantity, isProductOnlyTicket } from '../utils/productCatalog'
import { Boton, Cabeza, Cargando, Falla, Fila, Hoja, Img, Par, Pliegue, Pregunta, Rotulo, Texto, Vacio, mensajeDe, useAccion, useNav } from './base'
import { Dias } from './tiempo'
import { PLURAL, SERVICIOS, completa, enLista, enOrden, hora, larga, pesos, precioServicio, queSeHizo, registrosDe } from './reglas'
import { Cantidad } from './venta'

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Contar la caja del día, corregir lo contado (solo hoy) y reabrir un día cerrado. */
export const CierreDelDia: React.FC<{ fecha: string; conReabrir?: boolean }> = ({ fecha, conReabrir }) => {
  const { records, currentDate: hoy, closeDay, reopenDay } = usePos()
  const { avisa } = useNav()
  const [hoja, setHoja] = useState<'' | 'contar' | 'reabrir'>('')
  const [contado, setContado] = useState('')
  const { ocupado, error, haz, setError } = useAccion()
  const dia = records[fecha]
  const cerrado = Boolean(dia?.isClosed)
  const vendido = (dia?.tickets || []).reduce((n, t) => n + calculateTicketTotal(t, fecha), 0)
  const abre = () => { setContado(cerrado ? montoATexto(dia?.closingCash) : ''); setError(''); setHoja('contar') }
  return (
    <section className="nv-sep">
      {!cerrado ? <Boton tipo="gris" onClick={abre}>Cerrar Día</Boton> : (
        <div className="nv-tarjeta nv-visita">
          <h2>Día cerrado</h2>
          {dia?.closingCash !== undefined && <Par a="Total contado" b={pesos(dia.closingCash)} />}
          {dia?.discrepancy !== undefined && <Par a="Descuadre" b={<span className={dia.discrepancy ? 'nv-m-mal' : ''}>{pesos(dia.discrepancy)}</span>} />}
          <div className="nv-pila nv-cierre-b">
            {fecha === hoy && <Boton tipo="gris" onClick={abre}>Editar cierre</Boton>}
            {conReabrir && <Boton tipo="gris" onClick={() => setHoja('reabrir')}>Reabrir para editar</Boton>}
          </div>
        </div>
      )}
      {hoja === 'contar' && (
        <Hoja titulo={cerrado ? 'Editar cierre' : 'Cerrar Día'} sub={`Vendido: ${pesos(vendido)}. Si lo deja vacío, se anota exactamente lo vendido.`} cierra={() => setHoja('')}>
          <CampoDinero value={contado} onChange={setContado} etiqueta="Total contado" placeholder="Total contado" className="nv-campo nv-centro" />
          <Falla>{error}</Falla>
          <Boton ocupado={ocupado} onClick={() => { void haz(async () => { await closeDay(fecha, montoTecleado(contado)); avisa(cerrado ? 'Cierre guardado' : 'Día cerrado') }, 'No se pudo guardar el cierre.').then((bien) => { if (bien) setHoja('') }) }}>{cerrado ? 'Guardar cierre' : 'Cerrar Día'}</Boton>
        </Hoja>
      )}
      {hoja === 'reabrir' && (
        <Pregunta titulo="¿Reabrir el día?" sub={`${larga(fecha)} volverá a quedar abierto para agregar o corregir registros.`} si="Reabrir" cierra={() => setHoja('')}
          hacer={async () => { await reopenDay(fecha); avisa('Día reabierto') }} />
      )}
    </section>
  )
}

/** Cuántos servicios se han hecho desde el principio. */
export const EstadisticasServicios: React.FC = () => {
  const { records } = usePos()
  const cuenta = useMemo(() => {
    const c: Record<string, number> = {}
    for (const d of Object.values(records)) for (const t of d.tickets || []) for (const x of t.items || []) c[x.serviceId] = (c[x.serviceId] || 0) + Number(x.quantity || 0)
    return c
  }, [records])
  const total = Object.values(cuenta).reduce((n, x) => n + x, 0)
  return (
    <div className="nv-pliegues nv-sep">
      <Pliegue n="s_corte" titulo="Estadísticas de servicios" valor={total.toLocaleString('en-US')}>
        <div className="nv-cuentas">
          {SERVICIOS.map((x) => <div key={x} className={cuenta[x] ? '' : 'nv-cero'}><Img n={`s_${x}`} l={54} /><b>{(cuenta[x] || 0).toLocaleString('en-US')}</b><span>{PLURAL[x][cuenta[x] === 1 ? 0 : 1]}</span></div>)}
        </div>
      </Pliegue>
    </div>
  )
}

const DelDia: React.FC<{ fecha: string }> = ({ fecha }) => {
  const { records, retardos } = usePos()
  const { resumen } = useMemo(() => registrosDe(records, retardos || [], fecha, fecha), [records, retardos, fecha])
  const tickets = records[fecha]?.tickets || []
  const barberos = enOrden(Object.values(resumen.barbers), (x) => x.barber)
  const servicios: Record<string, number> = {}
  for (const t of tickets) for (const x of t.items || []) servicios[x.serviceId] = (servicios[x.serviceId] || 0) + Number(x.quantity || 0)
  const polvos = tickets.flatMap((t) => (t.products || []).filter((x) => x.id === 'polvo'))
  const unidades = polvos.reduce((n, x) => n + getProductQuantity(x), 0)
  return (
    <>
      {/* Sin los retardos el pago saldría de más: mejor esperar a tenerlos. */}
      {!retardos ? <Cargando filas={3} /> : barberos.length > 0 && (
        <section className="nv-tarjeta nv-visita nv-sep">
          <h2>Reparto del día</h2>
          {barberos.map((x) => <Par key={x.barber} a={nombreBarbero(x.barber)} b={pesos(x.netEarnings)} />)}
          <Par fuerte a="Ganado por UMBRA" b={pesos(resumen.managerGrossUtility)} />
        </section>
      )}
      {Object.keys(servicios).length > 0 && (
        <section className="nv-tarjeta nv-visita nv-sep">
          <h2>Servicios vendidos</h2>
          {SERVICIOS.filter((x) => servicios[x]).map((x) => <Par key={x} a={`${servicios[x]} ${PLURAL[x][servicios[x] === 1 ? 0 : 1].toLowerCase()}`} b={pesos(precioServicio(x, fecha) * servicios[x])} />)}
        </section>
      )}
      {unidades > 0 && (
        <section className="nv-tarjeta nv-visita nv-sep">
          <h2>Productos</h2>
          <Par a={`${cuantos(unidades, 'unidad', 'unidades')} de polvo`} b={pesos(polvos.reduce((n, x) => n + Number(x.amount || 0), 0))} />
          <Par a="Costo" b={pesos(polvos.reduce((n, x) => n + (calculateProductCost(x) || 0), 0))} />
          <Par a="Margen bruto" b={pesos(polvos.reduce((n, x) => n + (calculateProductGrossMargin(x) || 0), 0))} />
        </section>
      )}
    </>
  )
}

const tituloDe = (t: Ticket) => (t.items?.length ? (t.appointmentId ? 'Visita con cita' : 'Cliente sin cita') : t.products?.length ? 'Venta de producto' : 'Propina')

/** Los registros de hoy y de los siete días anteriores, sin nombres de clientes. */
export const RegistrosGerente: React.FC<{ fecha?: string; enBarra?: boolean }> = ({ fecha, enBarra }) => {
  const { records, currentDate: hoy, addTicket } = usePos()
  const { ir, avisa } = useNav()
  const [elegido, setElegido] = useState(fecha || '')
  const [producto, setProducto] = useState(false)
  const dia = elegido && canViewRecordDate(elegido, false, hoy) ? elegido : hoy
  const registro = records[dia]
  const cerrado = Boolean(registro?.isClosed)
  const tickets = useMemo(() => (
    [...(records[dia]?.tickets || [])].sort((x, y) => Date.parse(y.appointmentStart || y.timestamp || '') - Date.parse(x.appointmentStart || x.timestamp || ''))
  ), [records, dia])
  const ventas = tickets.filter(isProductOnlyTicket).length
  const vende = (n: number) => {
    const products = [createFixedProductLine('polvo', n)]
    const t = calculateTicketTotals([], products, 0, dia)
    addTicket(dia, { id: createRecordId(), date: dia, timestamp: new Date().toISOString(), items: [], products, tip: 0, subtotal: t.subtotal, total: t.total })
      .then(() => avisa('Venta registrada'))
      .catch((e: unknown) => avisa(mensajeDe(e, 'No se pudo registrar la venta.'), { mal: true }))
  }
  return (
    <div className="nv-pan">
      {enBarra ? <header className="nv-titulo"><h1>Registros</h1></header> : <Cabeza titulo="Registros" />}
      <Dias dia={dia} hoy={hoy} elige={setElegido} atras={MANAGER_HISTORY_DAYS_BACK} desde={getManagerHistoryStartDate(hoy)} />
      <main className={enBarra ? 'nv-con-nav' : 'nv-aire'}>
        <div className="nv-dia"><h2>{larga(dia)}</h2></div>
        <p className="nv-estado-d"><Rotulo tono={cerrado ? 'verde' : 'gris'}>{cerrado ? 'Cerrado' : 'Abierto'}</Rotulo><span>{cuantos(tickets.length - ventas, 'ticket', 'tickets')}, {cuantos(ventas, 'venta de producto', 'ventas de producto')}</span></p>
        <p className="nv-nota-g">Como gerente, aquí se muestran los registros de hoy y de los 7 días anteriores.</p>
        {!cerrado && (
          <div className="nv-dos">
            <Boton onClick={() => ir({ s: 'ticket', fecha: dia })}>Agregar ticket</Boton>
            <Boton tipo="gris" onClick={() => setProducto(true)}>Agregar producto</Boton>
          </div>
        )}
        {tickets.length ? (
          <div className="nv-tarjeta nv-citas-l">
            {tickets.map((t) => (
              <button key={t.id} type="button" className="nv-renglon" onClick={() => ir({ s: 'ticket', fecha: dia, ticket: t })}>
                <time>{hora(t.appointmentStart || t.timestamp)}</time>
                <Texto a={tituloDe(t)} b={<>{queSeHizo(t)}{t.items?.length ? <><br />{enLista(enOrden(getTicketBarbers(t, dia), (x) => x).map(nombreBarbero))}</> : null}</>} />
                <b>{pesos(calculateTicketTotal(t, dia))}</b>
              </button>
            ))}
          </div>
        ) : <Vacio titulo="Sin registros">Ese día no se registraron visitas.</Vacio>}
        <DelDia fecha={dia} />
        <CierreDelDia fecha={dia} conReabrir />
      </main>
      {producto && <Cantidad inicial={1} listo={vende} cierra={() => setProducto(false)} />}
    </div>
  )
}

/** «Corregir asistencia», con motivo obligatorio. */
export const CorregirAsistencia: React.FC<{ estado: string; fecha: string; cuando: string; conVisita: boolean; cierra: () => void; registrar: (motivo: string) => void; guardar: (a: 'finalizada' | 'inasistencia', motivo: string) => Promise<unknown> }> = ({ estado, fecha, cuando, conVisita, cierra, registrar, guardar }) => {
  const [a, setA] = useState<'finalizada' | 'inasistencia'>(estado === 'inasistencia' ? 'finalizada' : 'inasistencia')
  const [motivo, setMotivo] = useState('')
  const [confirma, setConfirma] = useState(false)
  const { ocupado, error, haz } = useAccion()
  const falta = motivo.trim().length < 5
  const anula = a === 'inasistencia' && conVisita
  const actual = estado === 'inasistencia' ? 'No asistió' : estado === 'finalizada' ? 'Asistió' : 'Pendiente'
  return (
    <Hoja titulo="Corregir asistencia" sub={`Estado actual: ${actual}. ${larga(fecha)}, ${hora(cuando).replace(/\.$/, '')}.`} cierra={cierra}>
      <div className="nv-cuatro nv-mitad">
        {([['finalizada', 'Asistió'], ['inasistencia', 'No asistió']] as const).map(([v, t]) => <button key={v} type="button" aria-pressed={a === v} onClick={() => { setA(v); setConfirma(false) }} className={`nv-chip ${a === v ? 'nv-on' : ''}`}>{t}</button>)}
      </div>
      <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500} aria-label="Motivo administrativo (obligatorio)" placeholder="Motivo administrativo (obligatorio). Por ejemplo, olvidaron registrar la visita." className="nv-campo nv-area" />
      {anula && <p className="nv-nota-g">El ticket activo se anulará y dejará de sumar en caja, comisiones y propinas. El registro histórico del ticket se conservará.</p>}
      {a === 'finalizada' && !conVisita && <p className="nv-nota-g">Puede registrar los servicios ahora. Si lo deja para después, vuelva a «Corregir asistencia».</p>}
      {falta && <p className="nv-nota-g">Escriba un motivo de al menos 5 letras.</p>}
      <Falla>{error}</Falla>
      <div className="nv-pila">
        {a === 'finalizada' && !conVisita && <Boton disabled={falta || ocupado} onClick={() => registrar(motivo.trim())}>Guardar y registrar servicios</Boton>}
        <Boton tipo={anula ? 'rojo-c' : 'gris'} ocupado={ocupado} disabled={falta} onClick={() => { if (anula && !confirma) { setConfirma(true); return } void haz(() => guardar(a, motivo.trim()), 'No se pudo corregir la asistencia.').then((bien) => { if (bien) cierra() }) }}>
          {confirma && anula ? 'Confirmar: anular el ticket' : a === 'finalizada' ? 'Guardar como asistió' : 'Guardar como inasistencia'}
        </Boton>
      </div>
    </Hoja>
  )
}

const ESTADOS: Record<string, [string, string]> = { finalizada: ['Atendida', 'verde'], inasistencia: ['No asistió', 'rojo'], pendiente: ['Pendiente', 'gris'], cancelada: ['Cancelada', 'gris'], cancelada_google: ['Cancelada', 'gris'] }
/** Solo fecha, hora y estado de las citas anteriores. */
/** El historial llega como fecha y hora completas, no como llave AAAA-MM-DD. */
const DIA_CITA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
const diaDeCita = (v: string): string => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : completa(DIA_CITA.format(d)) }
export const HistorialAnterior: React.FC<{ historial?: CitaAdmin['historial'] }> = ({ historial }) => (
  <section className="nv-tarjeta nv-visita nv-sep">
    <h2>Historial anterior</h2>
    {historial?.length ? historial.map((x, i) => {
      const [t, tono] = ESTADOS[x.status_cita] || [x.status_cita, 'gris']
      return <Fila key={`${x.inicio}-${i}`}><Texto a={diaDeCita(x.inicio)} b={hora(x.inicio)} /><Rotulo tono={tono}>{t}</Rotulo></Fila>
    }) : <p>No hay citas anteriores registradas.</p>}
  </section>
)
