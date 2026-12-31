import React, { useMemo, useState } from 'react'
import type { BarberId, CitaAdmin, Expense, Ticket as TicketDatos } from '../types'
import { CampoDinero } from '../components/CampoDinero'
import { usePos } from '../context/PosContext'
import { getCita } from '../utils/adminApi'
import { calculateTicketTotals, getBarbersForDate, normalizeBarberSelection } from '../utils/calculations'
import { barbero, nombreBarbero } from '../utils/equipo'
import { getExpenseDisplayName } from '../utils/expenseDisplay'
import { createRecordId, montoATexto, montoTecleado } from '../utils/formatting'
import { FIXED_PRODUCT_CATALOG, createFixedProductLine } from '../utils/productCatalog'
import { confirmAndDeleteVisit, isNoShowDueForVisit } from '../utils/visitDeletion'
import { Boton, Busto, Cabeza, Chip, Cifra, Falla, Fila, Hoja, Img, Interruptor, Pregunta, Redondo, Texto, Vacio, refresca, useAccion, useNav } from './base'
import { Icono } from './iconos'
import { HojaFechas, Mes, type Opcion } from './calendario'
import {
  DOS_HORAS, PLURAL, SERVICIOS, completa, cuandoFue, dicho, enLista, enOrden, finDeMes, frecuentes, gastosDe, hora, lunesDe, masDias, masMeses, mayuscula, mesLargo, mismoConcepto, periodo, pesos, polvosDe, precioServicio, queSeHizo,
} from './reglas'

const POLVO = FIXED_PRODUCT_CATALOG.polvo.unitPrice

const Cantidad: React.FC<{ inicial: number; listo: (n: number) => void; cierra: () => void; quitar?: boolean }> = ({ inicial, listo, cierra, quitar }) => {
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
      <Boton onClick={() => { listo(n); cierra() }}>{quitar ? 'Listo' : `Agregar ${pesos(n * POLVO)}`}</Boton>
      {quitar && <Boton tipo="texto-rojo" onClick={() => { listo(0); cierra() }}>Quitar producto</Boton>}
    </Hoja>
  )
}

/** Registrar visita, nuevo ticket o corrección de uno ya guardado. */
export const Ticket: React.FC<{ fecha: string; cita?: CitaAdmin; ticket?: TicketDatos }> = ({ fecha, cita, ticket }) => {
  const { records, currentDate, addTicket, updateTicket, deleteTicket, correctAttendance, reopenDay, closeDay } = usePos()
  const { atras, listo, avisa } = useNav()
  const equipo = useMemo(() => enOrden(getBarbersForDate(fecha), (x) => x), [fecha])
  const [servicios, setServicios] = useState<Record<string, number>>(() => Object.fromEntries((ticket?.items || []).map((x) => [x.serviceId, x.quantity])))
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

  const conDiaAbierto = async (guarda: () => Promise<unknown>) => {
    const dia = records[fecha]
    if (!dia?.isClosed) return guarda()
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
      ...(cita ? { appointmentId: cita.id, clientName: cita.cliente_nombre || '', ...(cita.cliente_telefono ? { clientPhone: cita.cliente_telefono } : {}) }
        : ticket?.appointmentId ? { appointmentId: ticket.appointmentId, clientName: ticket.clientName || '', ...(ticket.clientPhone ? { clientPhone: ticket.clientPhone } : {}) } : {}),
      products, tip, total: totales.total, subtotal: totales.subtotal, notes: nota.trim(),
    }
    const dia = todoElDia && items.length > 0
    if (ticket) await updateTicket(fecha, ticket.id, nuevo, dia)
    else if (cita) {
      const corrige = () => correctAttendance(cita.id, 'finalizada', 'Visita registrada por el administrador desde la cita.', nuevo, dia)
      const tarde = (estado: string) => estado === 'inasistencia' || Date.now() >= Date.parse(cita.inicio) + DOS_HORAS || Boolean(records[fecha]?.isClosed)
      if (tarde(cita.status_cita)) await corrige()
      else {
        try { await addTicket(fecha, nuevo, dia) } catch (causa) {
          // El sistema pudo marcar la inasistencia mientras se llenaba el ticket.
          const estado = [400, 409].includes((causa as { status?: number })?.status || 0) ? (await getCita(cita.id).catch(() => null))?.status_cita : undefined
          if (!estado || !tarde(estado)) throw causa
          await corrige()
        }
      }
    } else await conDiaAbierto(() => addTicket(fecha, nuevo, dia))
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
        {ticket && <Redondo i="basura" e="Eliminar registro" onClick={() => setHoja('eliminar')} />}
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
          <Interruptor on={todoElDia && items.length > 0} disabled={!items.length || !quien.length} cambia={setTodoElDia}>Aplicar al resto del día</Interruptor>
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

export const Productos: React.FC<{ cantidad: number; pon: (n: number) => void }> = ({ cantidad, pon }) => {
  const { currentDate, records, addTicket, reopenDay } = usePos()
  const { listo } = useNav()
  const [hoja, setHoja] = useState(false)
  const [id, setId] = useState(createRecordId)
  const { ocupado, error, haz } = useAccion()
  const total = pesos(cantidad * POLVO)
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
      </main>
      <div className="nv-pie-nav"><Boton ocupado={ocupado} disabled={!cantidad} onClick={() => { void haz(cobrar, 'No se pudo registrar la venta.') }}>{cantidad ? `Cobrar ${total}` : 'Cobrar'}</Boton></div>
      {hoja && <Cantidad inicial={1} listo={(n) => pon(cantidad + n)} cierra={() => setHoja(false)} />}
    </div>
  )
}

/** Lo gastado este mes; las fechas se cambian aparte, en una hoja. */
export const Gastos: React.FC = () => {
  const { currentDate: hoy, records } = usePos()
  const { ir } = useNav()
  const [filtro, setFiltro] = useState<{ a: string; b: string } | null>(null)
  const [abierto, setAbierto] = useState(false)
  const mes = hoy.slice(0, 7)
  const { a, b } = filtro || { a: `${mes}-01`, b: hoy }
  const meses = useMemo(() => gastosDe(records, a, b), [records, a, b])
  const opciones = useMemo<Opcion[]>(() => {
    const previo = masMeses(mes, -1)
    const lunes = lunesDe(hoy)
    const primero = Object.keys(records).filter((k) => records[k].expenses?.length).sort()[0] || `${mes}-01`
    return [
      ['Este mes', `${mes}-01`, hoy], ['Mes pasado', `${previo}-01`, finDeMes(previo)], ['Todos', primero, hoy],
      ['Esta semana', lunes, hoy], ['Semana pasada', masDias(lunes, -7), masDias(lunes, -1)], ['Ayer', masDias(hoy, -1), masDias(hoy, -1)],
    ]
  }, [records, mes, hoy])
  const nombre = filtro ? opciones.find(([, x, y]) => x === a && y === b)?.[0] || (a === b ? 'Un día' : 'Un periodo') : 'Este mes'
  return (
    <div className="nv-pan">
      <header className="nv-titulo"><h1>Gastos</h1><Chip on={Boolean(filtro)} aria-label={`Cambiar fechas: ${nombre}`} onClick={() => setAbierto(true)}><Icono n="calendario" t={17} />{nombre}</Chip></header>
      <main className="nv-aire">
        <Cifra rotulo={filtro ? periodo(a, b, hoy) : mesLargo(mes)} monto={pesos(meses.reduce((n, m) => n + m.total, 0))} n="gastos" />
        {meses.length ? meses.map((m) => (
          <section key={m.mes} className="nv-sep">
            {meses.length > 1 && <h2 className="nv-h3">{mesLargo(m.mes)}<small>{pesos(m.total)}</small></h2>}
            <div className="nv-tarjeta">
              {m.lista.map((x) => (
                <button key={x.id} type="button" className="nv-gasto" onClick={() => ir({ s: 'gasto', fecha: x.date, gasto: x })}>
                  <span><b>{mayuscula(getExpenseDisplayName(x))}</b><b>{pesos(x.amount)}</b><Icono n="sigue" t={15} color="#b5b5b5" /></span><small>{cuandoFue(x)}</small>
                </button>
              ))}
            </div>
          </section>
        )) : <Vacio titulo="Sin gastos">No hay gastos registrados en esas fechas.</Vacio>}
      </main>
      <div className="nv-pie-nav"><Boton onClick={() => ir({ s: 'gasto', fecha: a === b ? a : hoy })}>Registrar gasto</Boton></div>
      {abierto && <HojaFechas titulo="Ver gastos de" opciones={opciones} a={a} b={b} hoy={hoy} cierra={() => setAbierto(false)} elige={(x, y) => setFiltro(x === `${mes}-01` && y === hoy && x !== y ? null : { a: x, b: y })} />}
    </div>
  )
}

const CLAVE_FRECUENTES = 'umbra-gastos-frecuentes'
const leeFrecuentes = (): { si: string[]; no: string[] } => {
  try { const x = JSON.parse(localStorage.getItem(CLAVE_FRECUENTES) || '{}'); return { si: Array.isArray(x.si) ? x.si : [], no: Array.isArray(x.no) ? x.no : [] } } catch { return { si: [], no: [] } }
}
export const Gasto: React.FC<{ fecha: string; gasto?: Expense }> = ({ fecha: inicial, gasto }) => {
  const { currentDate, records, addExpense, updateExpense, deleteExpense } = usePos()
  const { atras, avisa } = useNav()
  const [monto, setMonto] = useState(() => montoATexto(gasto?.amount))
  const [concepto, setConcepto] = useState(gasto ? getExpenseDisplayName(gasto) : '')
  const [guardado, setGuardado] = useState(leeFrecuentes)
  const [recuerda, setRecuerda] = useState(false)
  const [pregunta, setPregunta] = useState(false)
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
        {gasto && <Boton tipo="texto-rojo" onClick={() => setPregunta(true)}>Eliminar gasto</Boton>}
      </footer>
      {pregunta && gasto && (
        <Pregunta titulo="¿Eliminar el gasto?" sub={`${getExpenseDisplayName(gasto)}, ${pesos(gasto.amount)}.`} si="Eliminar gasto" rojo cierra={() => setPregunta(false)}
          hacer={async () => { await deleteExpense(fecha, gasto.id); atras(); avisa('Gasto eliminado') }} />
      )}
    </div>
  )
}
