import React, { useMemo, useState } from 'react'
import type { BarberId, CitaAdmin, Expense, Ticket as TicketDatos } from '../types'
import { CampoDinero } from '../components/CampoDinero'
import { usePos } from '../context/PosContext'
import { getCita } from '../utils/adminApi'
import { esAdmin } from '../utils/adminAuth'
import { canViewRecordDate } from '../utils/historyAccess'
import { calculateTicketTotals, normalizeBarberSelection } from '../utils/calculations'
import { barbero, nombreBarbero } from '../utils/equipo'
import { getExpenseDisplayName } from '../utils/expenseDisplay'
import { createRecordId, montoATexto, montoTecleado } from '../utils/formatting'
import { FIXED_PRODUCT_CATALOG, calculateProductCost, calculateProductGrossMargin, createFixedProductLine, isProductOnlyTicket } from '../utils/productCatalog'
import { confirmAndDeleteVisit, isNoShowDueForVisit } from '../utils/visitDeletion'
import { Boton, Busto, Cabeza, Chip, Cifra, Falla, Fila, Hoja, Img, Interruptor, Par, Pregunta, Redondo, Texto, Vacio, refresca, useAccion, useNav } from './base'
import { Icono } from './iconos'
import { Mes, useRango } from './calendario'
import {
  faltanEnLimpieza,
  DOS_HORAS, PLURAL, SERVICIOS, completa, cuandoFue, dicho, enLista, enOrden, frecuentes, gastosDe, hora, mayuscula, mesLargo, mismoConcepto, pesos, polvosDe, precioServicio, queSeHizo, ventasDeProductos, type VentaDeProducto,
} from './reglas'

const POLVO = FIXED_PRODUCT_CATALOG.polvo.unitPrice

export const Cantidad: React.FC<{ inicial: number; listo: (n: number) => void; cierra: () => void; quitar?: boolean; /** Corrige una venta ya hecha: se queda abierta hasta que se guarde. */ guarda?: boolean; ocupado?: boolean; error?: string }> = ({ inicial, listo, cierra, quitar, guarda, ocupado, error = '' }) => {
  const [n, setN] = useState(Math.max(1, inicial))
  return (
    <Hoja e="Cantidad de polvo" cierra={cierra}>
      <div className="nv-cant">
        <Img n="polvo" l={148} /><h2>Polvo</h2><p>{pesos(POLVO)} por unidad</p>
        <div>
          <Redondo i="menos" t={22} e="Quitar uno" disabled={n < 2} onClick={() => setN(n - 1)} />
          <b aria-live="polite">{n}</b>
          <Redondo i="mas" t={22} e="Agregar uno" onClick={() => setN(n + 1)} />
        </div>
      </div>
      <Falla>{error}</Falla>
      <Boton ocupado={ocupado} disabled={guarda && n === inicial} onClick={() => { listo(n); if (!guarda) cierra() }}>{guarda ? `Guardar ${pesos(n * POLVO)}` : quitar ? 'Listo' : `Agregar ${pesos(n * POLVO)}`}</Boton>
      {quitar && <Boton tipo="texto-rojo" onClick={() => { listo(0); cierra() }}>Quitar producto</Boton>}
    </Hoja>
  )
}

/** Registrar visita, nuevo ticket o corrección de uno ya guardado. */
export const Ticket: React.FC<{ fecha: string; cita?: CitaAdmin; ticket?: TicketDatos; motivo?: string }> = ({ fecha, cita, ticket, motivo }) => {
  const { records, currentDate, addTicket, updateTicket, deleteTicket, correctAttendance, reopenDay, closeDay, acomodarLimpieza } = usePos()
  const { atras, listo, avisa } = useNav()
  // El gerente no guarda nombre ni teléfono del cliente, no reabre días solo y no borra ventas sin cita de un día ya cerrado.
  const admin = esAdmin()
  const puedeEliminar = admin || !records[fecha]?.isClosed || fecha === currentDate || Boolean(ticket?.appointmentId)
  // Quien ya se dio de baja solo aparece en los tickets donde ya estaba.
  const equipo = useMemo(() => {
    const atienden = normalizeBarberSelection(undefined, fecha)
    const estaban = ticket ? normalizeBarberSelection(ticket.participatingBarbers, fecha) : []
    return enOrden([...atienden, ...estaban.filter((x) => !atienden.includes(x))], (x) => x)
  }, [fecha, ticket])
  // Un ticket nuevo empieza sin nada elegido.
  const [servicios, setServicios] = useState<Record<string, number>>(() => (ticket ? Object.fromEntries(ticket.items.map((x) => [x.serviceId, x.quantity])) : {}))
  const [polvo, setPolvo] = useState(() => (ticket ? polvosDe(ticket) : 0))
  const [barberos, setBarberos] = useState<BarberId[]>(() => normalizeBarberSelection(ticket ? ticket.participatingBarbers : records[fecha]?.barberSelectionDefault, fecha))
  const [todoElDia, setTodoElDia] = useState(false)
  const [propina, setPropina] = useState(() => montoATexto(ticket?.tip))
  const [otraPropina, setOtraPropina] = useState(() => ![0, 20, 50, 100].includes(ticket?.tip || 0))
  const [nota, setNota] = useState(ticket?.notes || '')
  const [hoja, setHoja] = useState<'' | 'barberos' | 'propina' | 'polvo' | 'nota' | 'eliminar'>('')
  const [avisadoTarde, setAvisadoTarde] = useState(() => isNoShowDueForVisit(ticket?.appointmentStart))
  // El mismo identificador en todos los intentos: si se perdió la respuesta, volver a guardar no cobra dos veces.
  const [nuevoId] = useState(createRecordId)
  const { ocupado, error, haz } = useAccion()

  const items = Object.entries(servicios).filter(([, n]) => n > 0).map(([serviceId, quantity]) => ({ serviceId, quantity }))
  const products = [...(ticket?.products || []).filter((x) => x.id !== 'polvo'), ...(polvo ? [createFixedProductLine('polvo', polvo)] : [])]
  const tip = montoTecleado(propina) || 0
  const totales = calculateTicketTotals(items, products, tip, fecha)
  const nombre = cita?.cliente_nombre?.trim() || ticket?.clientName || ''
  const vacio = !items.length && !products.length && !tip
  const quien = equipo.filter((x) => barberos.includes(x))
  // «Aplicar al resto del día» solo tiene sentido si lo marcado es distinto de lo que ya viene marcado ese día.
  const delDia = normalizeBarberSelection(records[fecha]?.barberSelectionDefault, fecha)
  const distinto = quien.length !== delDia.length || quien.some((x) => !delDia.includes(x))
  // Al dejar a alguien fuera el día que le tocaba limpiar, acomodar la limpieza es opcional.
  const sinLimpiar = fecha === currentDate && todoElDia && distinto ? faltanEnLimpieza(fecha, quien) : []
  const [limpieza, setLimpieza] = useState(() => Boolean(records[fecha]?.limpiezaAcomodada))

  const conDiaAbierto = async (guarda: () => Promise<unknown>) => {
    const dia = records[fecha]
    if (!dia?.isClosed || !admin) return guarda()
    // Un ticket nuevo no entra en un día cerrado: se abre, se guarda y se deja como estaba.
    await reopenDay(fecha)
    try { return await guarda() } finally { if (dia.closingCash !== undefined) await closeDay(fecha, dia.closingCash).catch(() => undefined) }
  }
  const guardar = async () => {
    const ahora = Date.now()
    const nuevo: TicketDatos = {
      id: ticket?.id || nuevoId,
      date: fecha,
      timestamp: ticket?.timestamp || (cita && (cita.status_cita === 'inasistencia' || fecha !== currentDate) ? cita.inicio : new Date(ahora).toISOString()),
      items,
      participatingBarbers: items.length ? quien : [],
      ...(ticket?.registeredBy ? { registeredBy: ticket.registeredBy } : {}),
      ...(ticket?.registeredAt ? { registeredAt: ticket.registeredAt } : {}),
      ...(cita ? { appointmentId: cita.id, ...(admin ? { clientName: cita.cliente_nombre || '', ...(cita.cliente_telefono ? { clientPhone: cita.cliente_telefono } : {}) } : {}) }
        : ticket?.appointmentId ? { appointmentId: ticket.appointmentId, ...(admin ? { clientName: ticket.clientName || '', ...(ticket.clientPhone ? { clientPhone: ticket.clientPhone } : {}) } : {}) } : {}),
      products, tip, total: totales.total, subtotal: totales.subtotal, notes: nota.trim(),
    }
    const dia = todoElDia && distinto && items.length > 0
    if (ticket) await updateTicket(fecha, ticket.id, nuevo, dia)
    else if (cita) {
      const corrige = () => correctAttendance(cita.id, 'finalizada', motivo || 'Visita registrada por el administrador desde la cita.', nuevo, dia)
      const tarde = (estado: string) => estado === 'inasistencia' || Date.now() >= Date.parse(cita.inicio) + DOS_HORAS || Boolean(records[fecha]?.isClosed)
      // El gerente solo corrige una asistencia cuando escribió el motivo.
      if (motivo) await corrige()
      else if (!admin) await addTicket(fecha, nuevo, dia)
      else if (tarde(cita.status_cita)) await corrige()
      else {
        try { await addTicket(fecha, nuevo, dia) } catch (causa) {
          // El sistema pudo marcar la inasistencia mientras se llenaba el ticket.
          const estado = [400, 409].includes((causa as { status?: number })?.status || 0) ? (await getCita(cita.id).catch(() => null))?.status_cita : undefined
          if (!estado || !tarde(estado)) throw causa
          await corrige()
        }
      }
    } else await conDiaAbierto(() => addTicket(fecha, nuevo, dia))
    // La visita ya quedó guardada: si esto falla, se puede acomodar desde Limpieza.
    if (dia && sinLimpiar.length && limpieza !== Boolean(records[fecha]?.limpiezaAcomodada)) await acomodarLimpieza(fecha, limpieza).catch(() => avisa('La visita se guardó; acomode la limpieza desde Limpieza.'))
    refresca('cita'); refresca('cliente:')
    const que = queSeHizo(nuevo)
    atras()
    listo({ titulo: ticket ? 'Visita actualizada' : cita ? 'Visita registrada' : 'Ticket registrado', detalle: nombre ? `${nombre}, ${que.charAt(0).toLowerCase()}${que.slice(1)}` : que, monto: pesos(totales.total) })
  }
  const eliminar = async () => {
    if (!ticket) return
    let pideConfirmar = false
    const r = await confirmAndDeleteVisit({
      appointmentStart: ticket.appointmentStart,
      confirm: () => { if (!ticket.appointmentStart || avisadoTarde || !isNoShowDueForVisit(ticket.appointmentStart)) return true; pideConfirmar = true; return false },
      deleteVisit: (tarde) => deleteTicket(fecha, ticket.id, tarde),
    })
    if (pideConfirmar) { setAvisadoTarde(true); throw new globalThis.Error('Ya pasaron 2 horas desde la cita. Lea el aviso y confirme de nuevo.') }
    if (!r.deleted) return
    refresca('cita'); refresca('cliente:')
    atras()
    avisa('Registro eliminado')
  }
  const toca = (id: string) => setServicios((s) => { const n = { ...s }; if (n[id]) delete n[id]; else n[id] = 1; return n })
  const Servicio = (id: string) => (
    <button key={id} type="button" aria-pressed={Boolean(servicios[id])} onClick={() => toca(id)} className={`nv-serv ${servicios[id] ? 'nv-on' : ''}`}>
      <Img n={`s_${id}`} l={74} /><b>{PLURAL[id][0]}{servicios[id] > 1 ? ` × ${servicios[id]}` : ''}</b><small>{pesos(precioServicio(id, fecha))}</small>{servicios[id] ? <i><Icono n="listo" t={14} /></i> : null}
    </button>
  )
  return (
    <div className="nv-pan">
      <Cabeza cerrar titulo={ticket ? 'Editar visita' : cita ? 'Registrar visita' : 'Nuevo ticket'} sub={nombre || (fecha === currentDate ? '' : dicho(fecha, currentDate))}>
        {ticket && puedeEliminar && <Redondo i="basura" e="Eliminar registro" onClick={() => setHoja('eliminar')} />}
      </Cabeza>
      <main className="nv-aire">
        <div className="nv-servs">
          {SERVICIOS.map(Servicio)}
          <button type="button" aria-pressed={polvo > 0} onClick={() => setHoja('polvo')} className={`nv-serv ${polvo ? 'nv-on' : ''}`}>
            <Img n="polvo" l={74} /><b>Productos</b><small>{polvo ? `Polvo × ${polvo}` : 'Agregar'}</small>{polvo ? <i><Icono n="listo" t={14} /></i> : null}
          </button>
        </div>
        <div className="nv-ajustes">
          <Fila onClick={() => setHoja('barberos')}><b>Barberos</b><span>{enLista(quien.map(nombreBarbero)) || 'Seleccionar'}</span></Fila>
          <Fila onClick={() => setHoja('propina')}><b>Propina</b><span>{pesos(tip)}</span></Fila>
          <Fila onClick={() => setHoja('nota')}><b>Nota</b><span className="nv-corta">{nota.trim() || 'Agregar'}</span></Fila>
        </div>
        <Falla>{error}</Falla>
      </main>
      <footer className="nv-cobro">
        <p aria-live="polite">{pesos(totales.total)}</p>
        <Boton ocupado={ocupado} disabled={vacio || (items.length > 0 && !quien.length)} onClick={() => { void haz(guardar, 'No se pudo guardar la visita.') }}>Guardar</Boton>
      </footer>
      {hoja === 'barberos' && (
        <Hoja titulo="Barberos" cierra={() => setHoja('')}>
          <div className="nv-elige">
            {equipo.map((x) => {
              const on = barberos.includes(x)
              return <button key={x} type="button" role="checkbox" aria-checked={on} onClick={() => setBarberos(on ? barberos.filter((y) => y !== x) : [...barberos, x])}><Busto gerente={barbero(x)?.gerente} l={48} /><b>{nombreBarbero(x)}</b><i>{on && <Icono n="listo" t={16} />}</i></button>
            })}
          </div>
          <Interruptor on={todoElDia && distinto} disabled={!quien.length || !distinto} cambia={setTodoElDia}>Aplicar al resto del día</Interruptor>
          {sinLimpiar.length > 0 && <Interruptor on={limpieza} cambia={setLimpieza}>Acomodar limpieza sin {enLista(sinLimpiar.map(nombreBarbero))}</Interruptor>}
          <Boton disabled={!quien.length} onClick={() => setHoja('')}>Listo</Boton>
        </Hoja>
      )}
      {hoja === 'propina' && (
        <Hoja titulo="Propina" cierra={() => setHoja('')}>
          <div className="nv-cuatro">{[0, 20, 50, 100].map((x) => <Chip key={x} on={tip === x && !otraPropina} onClick={() => { setOtraPropina(false); setPropina(montoATexto(x)) }}>{x ? pesos(x) : 'Sin'}</Chip>)}</div>
          <CampoDinero value={otraPropina ? propina : ''} onChange={(x) => { setOtraPropina(x !== ''); setPropina(x) }} etiqueta="Otro monto" placeholder="Otro monto" className="nv-campo nv-centro" />
          <Boton onClick={() => setHoja('')}>Listo</Boton>
        </Hoja>
      )}
      {hoja === 'nota' && (
        <Hoja titulo="Nota" cierra={() => setHoja('')}>
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={3} maxLength={500} aria-label="Nota del ticket" placeholder="Solo la ve el equipo" className="nv-campo nv-area" />
          <Boton onClick={() => setHoja('')}>Listo</Boton>
        </Hoja>
      )}
      {hoja === 'polvo' && <Cantidad inicial={polvo} quitar={polvo > 0} listo={setPolvo} cierra={() => setHoja('')} />}
      {hoja === 'eliminar' && ticket && (
        <Pregunta titulo="¿Eliminar este registro?" si="Eliminar registro" rojo cierra={() => setHoja('')} hacer={eliminar}
          sub={!ticket.appointmentStart ? `Se quitarán ${pesos(totales.total)} de los registros del día.`
            : avisadoTarde ? 'La cita quedará como inasistencia y el cliente recibirá el aviso por WhatsApp.'
              : `La cita volverá a quedar pendiente. Si no se registra antes de las ${hora(Date.parse(ticket.appointmentStart) + DOS_HORAS)}, se marcará como inasistencia y se avisará al cliente.`} />
      )}
    </div>
  )
}

/** Una venta a la vista, con lo que se puede hacer con ella. */
const DetalleVenta: React.FC<{ venta: VentaDeProducto; cierra: () => void }> = ({ venta: { ticket, nombre, monto }, cierra }) => {
  const { updateTicket, deleteTicket, records, currentDate } = usePos()
  const admin = esAdmin()
  const puedeEliminar = admin || (isProductOnlyTicket(ticket) && (!records[ticket.date]?.isClosed || ticket.date === currentDate))
  const { ir, avisa } = useNav()
  const [paso, setPaso] = useState<'' | 'editar' | 'eliminar'>('')
  const { ocupado, error, haz } = useAccion()
  const soloPolvo = ticket.products.every((x) => x.id === 'polvo')
  const editar = async (n: number) => {
    const products = [createFixedProductLine('polvo', n)]
    const t = calculateTicketTotals([], products, 0, ticket.date)
    await updateTicket(ticket.date, ticket.id, { ...ticket, products, subtotal: t.subtotal, total: t.total }, false)
    avisa('Venta actualizada')
    cierra()
  }
  if (paso === 'eliminar') {
    return (
      <Pregunta titulo="¿Eliminar esta venta?" sub={<>{nombre}, {pesos(monto)}<br />{cuandoFue(ticket)}</>} si="Eliminar venta" rojo cierra={cierra}
        hacer={async () => { await deleteTicket(ticket.date, ticket.id, false); avisa('Venta eliminada') }} />
    )
  }
  if (paso === 'editar') return <Cantidad guarda inicial={polvosDe(ticket)} ocupado={ocupado} error={error} listo={(n) => { void haz(() => editar(n), 'No se pudo guardar la venta.') }} cierra={cierra} />
  return (
    <Hoja titulo={nombre} cierra={cierra}>
      <p className="nv-gasto-m">{pesos(monto)}</p>
      <p className="nv-hoja-s nv-gasto-f">{cuandoFue(ticket)}</p>
      {!admin && ticket.products.filter((x) => x.id === 'polvo').map((x, i) => <React.Fragment key={i}><Par a="Costo" b={pesos(calculateProductCost(x) || 0)} /><Par a="Margen bruto" b={pesos(calculateProductGrossMargin(x) || 0)} /></React.Fragment>)}
      <div className="nv-pila">
        <Boton onClick={() => { if (soloPolvo) setPaso('editar'); else { cierra(); ir({ s: 'ticket', fecha: ticket.date, ticket }) } }}>Editar venta</Boton>
        {puedeEliminar && <Boton tipo="rojo-c" onClick={() => setPaso('eliminar')}>Eliminar venta</Boton>}
        <Boton tipo="gris" onClick={cierra}>Cancelar</Boton>
      </div>
    </Hoja>
  )
}
const DE_PRIMERO = 5
/** Lo último que se vendió. Una venta sola se corrige aquí mismo; la de una visita, en su registro. */
const VentasRecientes: React.FC = () => {
  const { records, currentDate } = usePos()
  const admin = esAdmin()
  const { ir } = useNav()
  const [cuantas, setCuantas] = useState(DE_PRIMERO)
  const [elegida, setElegida] = useState<VentaDeProducto | null>(null)
  // El gerente ve las de hoy y los siete días anteriores.
  const ventas = useMemo(() => ventasDeProductos(records).filter((x) => canViewRecordDate(x.ticket.date, admin, currentDate)), [records, admin, currentDate])
  if (!ventas.length) return null
  return (
    <section className="nv-sep">
      <h2 className="nv-h3">Ventas recientes</h2>
      <div className="nv-tarjeta">
        {ventas.slice(0, cuantas).map((x) => (
          <button key={x.ticket.id} type="button" className="nv-gasto" onClick={() => { if (x.sola) setElegida(x); else ir({ s: 'ticket', fecha: x.ticket.date, ticket: x.ticket }) }}>
            <span><b>{x.nombre}</b><b>{pesos(x.monto)}</b><Icono n="sigue" t={15} color="#b5b5b5" /></span>
            <small>{!x.sola && <>{x.ticket.clientName?.trim() || 'En una visita'}<br /></>}{cuandoFue(x.ticket)}</small>
          </button>
        ))}
      </div>
      {ventas.length > cuantas && <Boton tipo="gris" className="nv-mas" onClick={() => setCuantas(cuantas + 10)}>Ver más</Boton>}
      {elegida && <DetalleVenta venta={elegida} cierra={() => setElegida(null)} />}
    </section>
  )
}

export const Productos: React.FC<{ cantidad: number; pon: (n: number) => void }> = ({ cantidad, pon }) => {
  const { currentDate, records, addTicket, reopenDay } = usePos()
  const { listo } = useNav()
  const [hoja, setHoja] = useState(false)
  const [id, setId] = useState(createRecordId)
  const { ocupado, error, haz } = useAccion()
  const total = pesos(cantidad * POLVO)
  // Con la caja cerrada el gerente no vende: primero la reabre en Registros.
  const sinCaja = !esAdmin() && Boolean(records[currentDate]?.isClosed)
  const cobrar = async () => {
    const products = [createFixedProductLine('polvo', cantidad)]
    const t = calculateTicketTotals([], products, 0, currentDate)
    if (records[currentDate]?.isClosed) await reopenDay(currentDate)
    await addTicket(currentDate, { id, date: currentDate, timestamp: new Date().toISOString(), items: [], products, tip: 0, subtotal: t.subtotal, total: t.total })
    setId(createRecordId())
    pon(0)
    listo({ titulo: 'Venta registrada', detalle: cantidad === 1 ? '1 unidad de polvo' : `${cantidad} unidades de polvo`, monto: pesos(t.total) })
  }
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Productos</h1></header>
      <main className="nv-aire">
        <button type="button" className="nv-prod" onClick={() => setHoja(true)}>
          <Img n="polvo" l={88} /><Texto a="Polvo" b={pesos(POLVO)} clase="nv-texto-g" /><span className="nv-redondo nv-redondo-negro"><Icono n="mas" /></span>
        </button>
        {cantidad > 0 && (
          <>
            <h2 className="nv-h3">Resumen de venta</h2>
            <div className="nv-tarjeta nv-sube">
              <div className="nv-venta">
                <Img n="polvo" l={56} /><Texto a="Polvo" b={total} />
                <div className="nv-paso">
                  <Redondo i={cantidad === 1 ? 'basura' : 'menos'} t={18} e="Quitar uno" onClick={() => pon(cantidad - 1)} />
                  <b aria-live="polite">{cantidad}</b>
                  <Redondo i="mas" t={18} e="Agregar uno" onClick={() => pon(cantidad + 1)} />
                </div>
              </div>
              <p className="nv-total"><span>Total</span><b>{total}</b></p>
            </div>
          </>
        )}
        <Falla>{error}</Falla>
        <VentasRecientes />
      </main>
      <div className="nv-pie-nav">{sinCaja && <p className="nv-nota-g">La caja de hoy está cerrada. Para vender, reábrala en Registros.</p>}<Boton ocupado={ocupado} disabled={!cantidad || sinCaja} onClick={() => { void haz(cobrar, 'No se pudo registrar la venta.') }}>{cantidad ? `Cobrar ${total}` : 'Cobrar'}</Boton></div>
      {hoja && <Cantidad inicial={1} listo={(n) => pon(cantidad + n)} cierra={() => setHoja(false)} />}
    </div>
  )
}

/** Un gasto a la vista, con lo que se puede hacer con él. */
export const DetalleGasto: React.FC<{ gasto: Expense; cierra: () => void }> = ({ gasto, cierra }) => {
  const { deleteExpense } = usePos()
  const { ir, avisa } = useNav()
  const [elimina, setElimina] = useState(false)
  const nombre = mayuscula(getExpenseDisplayName(gasto))
  if (elimina) {
    return (
      <Pregunta titulo="¿Eliminar este gasto?" sub={<>{nombre}, {pesos(gasto.amount)}<br />{cuandoFue(gasto)}</>} si="Eliminar gasto" rojo cierra={cierra}
        hacer={async () => { await deleteExpense(gasto.date, gasto.id); avisa('Gasto eliminado') }} />
    )
  }
  return (
    <Hoja titulo={nombre} cierra={cierra}>
      <p className="nv-gasto-m">{pesos(gasto.amount)}</p>
      <p className="nv-hoja-s nv-gasto-f">{cuandoFue(gasto)}</p>
      <div className="nv-pila">
        <Boton onClick={() => { cierra(); ir({ s: 'gasto', fecha: gasto.date, gasto }) }}>Editar gasto</Boton>
        <Boton tipo="rojo-c" onClick={() => setElimina(true)}>Eliminar gasto</Boton>
        <Boton tipo="gris" onClick={cierra}>Cancelar</Boton>
      </div>
    </Hoja>
  )
}
/** Un renglón de gasto: concepto, cantidad y cuándo fue. */
export const RenglonGasto: React.FC<{ x: Expense; onClick: () => void }> = ({ x, onClick }) => (
  <button type="button" className="nv-gasto" onClick={onClick}>
    <span><b>{mayuscula(getExpenseDisplayName(x))}</b><b>{pesos(x.amount)}</b><Icono n="sigue" t={15} color="#b5b5b5" /></span><small>{cuandoFue(x)}</small>
  </button>
)

/** Lo gastado este mes; las fechas se cambian aparte, en una hoja. */
export const Gastos: React.FC = () => {
  const { currentDate: hoy, records } = usePos()
  const { ir } = useNav()
  const [elegido, setElegido] = useState<Expense | null>(null)
  const primero = useMemo(() => Object.keys(records).filter((k) => records[k].expenses?.length).sort()[0] || '', [records])
  const { a, b, rotulo, boton } = useRango(hoy, primero, 'Ver gastos de')
  const meses = useMemo(() => gastosDe(records, a, b), [records, a, b])
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Gastos</h1>{boton}</header>
      <main className="nv-aire">
        <Cifra rotulo={rotulo} monto={pesos(meses.reduce((n, m) => n + m.total, 0))} n="gastos" />
        {meses.length ? meses.map((m) => (
          <section key={m.mes} className="nv-sep">
            {meses.length > 1 && <h2 className="nv-h3">{mesLargo(m.mes)}<small>{pesos(m.total)}</small></h2>}
            <div className="nv-tarjeta">{m.lista.map((x) => <RenglonGasto key={x.id} x={x} onClick={() => setElegido(x)} />)}</div>
          </section>
        )) : <Vacio titulo="Sin gastos">No hay gastos registrados en esas fechas.</Vacio>}
      </main>
      <div className="nv-pie-nav"><Boton onClick={() => ir({ s: 'gasto', fecha: a === b ? a : hoy })}>Registrar gasto</Boton></div>
      {elegido && <DetalleGasto gasto={elegido} cierra={() => setElegido(null)} />}
    </div>
  )
}

const CLAVE_FRECUENTES = 'umbra-gastos-frecuentes'
const leeFrecuentes = (): { si: string[]; no: string[] } => {
  try { const x = JSON.parse(localStorage.getItem(CLAVE_FRECUENTES) || '{}'); return { si: Array.isArray(x.si) ? x.si : [], no: Array.isArray(x.no) ? x.no : [] } } catch { return { si: [], no: [] } }
}
export const Gasto: React.FC<{ fecha: string; gasto?: Expense }> = ({ fecha: inicial, gasto }) => {
  const { currentDate, records, addExpense, updateExpense } = usePos()
  const { atras, avisa } = useNav()
  const [monto, setMonto] = useState(() => montoATexto(gasto?.amount))
  const [concepto, setConcepto] = useState(gasto ? getExpenseDisplayName(gasto) : '')
  const [guardado, setGuardado] = useState(leeFrecuentes)
  const [recuerda, setRecuerda] = useState(false)
  const [fecha, setFecha] = useState(inicial)
  const [mes, setMes] = useState('')
  const [nuevoId] = useState(createRecordId)
  const { ocupado, error, haz } = useAccion()
  const lista = useMemo(() => frecuentes(records, currentDate, guardado.si, guardado.no), [records, currentDate, guardado])
  const texto = concepto.trim()
  const elegido = lista.find((x) => mismoConcepto(x, texto))
  const valor = montoTecleado(monto) || 0
  const anota = (x: { si: string[]; no: string[] }) => {
    setGuardado(x)
    try { localStorage.setItem(CLAVE_FRECUENTES, JSON.stringify(x)) } catch { /* Solo se pierde el atajo. */ }
  }
  const guardar = async () => {
    const x: Expense = { ...(gasto || {}), id: gasto?.id || nuevoId, date: fecha, timestamp: gasto?.timestamp || new Date().toISOString(), description: mayuscula(texto), amount: valor }
    if (gasto) await updateExpense(fecha, gasto.id, x)
    else await addExpense(fecha, x)
    if (recuerda && !elegido) anota({ si: [mayuscula(texto), ...guardado.si], no: guardado.no.filter((y) => !mismoConcepto(y, texto)) })
    atras()
    avisa(gasto ? 'Cambios guardados' : 'Gasto registrado')
  }
  return (
    <div className="nv-pan">
      <Cabeza titulo={gasto ? 'Editar gasto' : 'Nuevo gasto'} />
      <main className="nv-aire">
        <label className="nv-monto"><span>$</span><CampoDinero value={monto} onChange={setMonto} etiqueta="Monto" placeholder="0" className="nv-monto-i" /></label>
        <h2 className="nv-h3">Concepto</h2>
        <input value={concepto} onChange={(e) => setConcepto(e.target.value)} maxLength={120} placeholder="Por ejemplo, velador" aria-label="Concepto" autoComplete="off" className="nv-campo" />
        {texto && !elegido && <Interruptor on={recuerda} cambia={setRecuerda}>Guardar en frecuentes</Interruptor>}
        {lista.length > 0 && (
          <>
            <h2 className="nv-h3">Frecuentes</h2>
            <div className="nv-chips-v">{lista.map((x) => <Chip key={x} on={x === elegido} onClick={() => setConcepto(x === elegido ? '' : x)}>{x}</Chip>)}</div>
            {elegido && <Boton tipo="texto" className="nv-chico" onClick={() => { anota({ si: guardado.si.filter((y) => !mismoConcepto(y, elegido)), no: [...guardado.no, elegido] }) }}>Quitar «{elegido}» de frecuentes</Boton>}
          </>
        )}
        <h2 className="nv-h3">Fecha</h2>
        {gasto ? <p className="nv-campo nv-fecha">{cuandoFue(gasto)}</p>
          : <button type="button" className="nv-campo nv-fecha" onClick={() => setMes(fecha.slice(0, 7))}>{completa(fecha)}<Icono n="calendario" t={19} /></button>}
        <Falla>{error}</Falla>
      </main>
      {mes && (
        <Hoja titulo="Seleccione el día" cierra={() => setMes('')}>
          <Mes mes={mes} cambiaMes={setMes} hoy={currentDate} a={fecha} hasta={currentDate} elige={(k) => { setFecha(k); setMes('') }} />
        </Hoja>
      )}
      <footer className="nv-pie">
        <Boton ocupado={ocupado} disabled={!texto || valor <= 0} onClick={() => { void haz(guardar, 'No se pudo guardar el gasto.') }}>{gasto ? 'Guardar cambios' : 'Guardar'}</Boton>
      </footer>
    </div>
  )
}
