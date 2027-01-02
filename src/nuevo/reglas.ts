// Reglas del diseño nuevo, sin React ni red, para poder probarlas.
import type { Agenda, CitaAdmin, DailyRecord, EventoAgenda, Expense, RetardoBarbero, Ticket } from '../types'
import type { WaitlistCliente } from '../utils/adminApi'
import { getCleaningRotationWeeks } from '../utils/cleaningRotation.js'
import { calculateFinancialSummary, calculateTicketTotal, getServicePrice, type FinancialSummary } from '../utils/calculations'
import { barbero, fasesDelDia } from '../utils/equipo'
import { getExpenseDisplayName } from '../utils/expenseDisplay'
import { horaDoce } from '../utils/fechas'
import { getMexicoDateKey } from '../utils/formatting'
import { getProductQuantity } from '../utils/productCatalog'

const MINUTO = 60_000
export const DOS_HORAS = 120 * MINUTO
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const minuscula = (texto: string) => texto.charAt(0).toLowerCase() + texto.slice(1)
export const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1)

// ---------- dinero ----------
/** $1,234 o $1,234.50: los centavos solo se escriben cuando existen. */
export const pesos = (monto: number): string => {
  const centavos = Math.round((Math.abs(monto) + Number.EPSILON) * 100)
  const texto = (centavos / 100).toLocaleString('en-US', centavos % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {})
  return `${monto < 0 && centavos ? '−' : ''}$${texto}`
}

// ---------- fechas (las llaves son AAAA-MM-DD) ----------
const partes = (k: string) => k.split('-').map(Number)
const fecha = (k: string) => { const [y, m, d] = partes(k); return new Date(Date.UTC(y, m - 1, d, 12)) }
export const masDias = (k: string, n: number): string => new Date(fecha(k).getTime() + n * 86_400_000).toISOString().slice(0, 10)
export const diaSemana = (k: string): number => fecha(k).getUTCDay()
export const lunesDe = (k: string): string => masDias(k, -((diaSemana(k) + 6) % 7))
export const finDeMes = (mes: string): string => { const [y, m] = partes(mes); return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10) }
export const masMeses = (mes: string, n: number): string => { const [y, m] = partes(mes); return new Date(Date.UTC(y, m - 1 + n, 1, 12)).toISOString().slice(0, 7) }
export const mesLargo = (mes: string): string => { const [y, m] = partes(mes); return `${mayuscula(MESES[m - 1])} ${y}` }
export const corta = (k: string): string => `${partes(k)[2]} de ${MESES[partes(k)[1] - 1]}`
export const larga = (k: string): string => `${DIAS[diaSemana(k)]} ${corta(k)}`
export const abreviado = (k: string): string => DIAS[diaSemana(k)].slice(0, 3)
export const dicho = (k: string, hoy: string): string => (
  k === hoy ? 'Hoy' : k === masDias(hoy, -1) ? 'Ayer' : k === masDias(hoy, 1) ? 'Mañana'
    : k > hoy && k <= masDias(hoy, 6) ? `${DIAS[diaSemana(k)]} ${partes(k)[2]}` : `${larga(k)}${k.slice(0, 4) === hoy.slice(0, 4) ? '' : ` de ${k.slice(0, 4)}`}`
)
export const textoRango = (a: string, b: string): string => (
  a === b ? larga(a) : a.slice(0, 7) === b.slice(0, 7) ? `${partes(a)[2]} al ${corta(b)}` : `${corta(a)} al ${corta(b)}`
)
/** Martes 13 de noviembre de 2026 */
export const completa = (k: string): string => `${larga(k)} de ${k.slice(0, 4)}`
/** Un mes entero (o lo que va de este), un día o un rango, siempre con el año. */
export const periodo = (a: string, b: string, hoy: string): string => {
  const mes = a.slice(0, 7)
  if (a.endsWith('-01') && b.slice(0, 7) === mes && (b === finDeMes(mes) || (b === hoy && a !== b))) return mesLargo(mes)
  if (a === b) return completa(a)
  return `${a.slice(0, 4) === b.slice(0, 4) ? textoRango(a, b) : `${corta(a)} de ${a.slice(0, 4)} al ${corta(b)}`} de ${b.slice(0, 4)}`
}
const FORMATO_HORA = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit', hour12: true })
/** 3:40 p.m., sin que el «p.m.» pueda quedar en otro renglón. */
export const hora = (valor: string | number | null | undefined): string => {
  const d = new Date(valor ?? '')
  return Number.isNaN(d.getTime()) ? '' : FORMATO_HORA.format(d).replace(/\s?AM$/, '\u00a0a.m.').replace(/\s?PM$/, '\u00a0p.m.')
}
/** 15:40 → 3:40 p.m. */
export const horaTexto = horaDoce

export const digitos = (texto: string) => texto.replace(/\D/g, '')
/** +52 1 443 123 4567 → 443 123 4567 */
export const telefonoCorto = (telefono?: string | null): string => {
  const d = digitos(telefono || '').slice(-10)
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : telefono || ''
}
/** Para marcar: sin el 1 que WhatsApp agrega a los celulares de México. */
export const enlaceTel = (telefono: string): string => {
  const d = digitos(telefono)
  return `tel:+${d.length === 10 ? `52${d}` : d.length === 13 && d.startsWith('521') ? `52${d.slice(3)}` : d}`
}
export const iniciales = (nombre: string): string => nombre.trim().split(/\s+/).filter((x) => /^[\p{L}\d]/u.test(x)).slice(0, 2).map((x) => [...x][0].toUpperCase()).join('')

// ---------- citas ----------
export const ROTULO_SERVICIO: Record<string, string> = { corte: 'corte', barba: 'barba', ceja: 'ceja', bigote: 'bigote', rasurado: 'rasurado' }
export const SERVICIOS = ['corte', 'barba', 'ceja', 'bigote', 'rasurado']
export const PLURAL: Record<string, [string, string]> = { corte: ['Corte', 'Cortes'], barba: ['Barba', 'Barbas'], ceja: ['Ceja', 'Cejas'], bigote: ['Bigote', 'Bigotes'], rasurado: ['Rasurado', 'Rasurados'], polvo: ['Polvo', 'Polvos'] }
export const enLista = (lista: string[]): string => (lista.length > 1 ? `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}` : lista[0] || '')
export const polvosDe = (ticket: Pick<Ticket, 'products'>): number => (
  (ticket.products || []).filter((x) => x.id === 'polvo').reduce((n, x) => n + getProductQuantity(x), 0)
)
/** «Corte, barba y polvo × 2» */
export const queSeHizo = (ticket: Pick<Ticket, 'items' | 'products' | 'tip'>): string => {
  const lista = [...(ticket.items || [])].sort((a, b) => SERVICIOS.indexOf(a.serviceId) - SERVICIOS.indexOf(b.serviceId))
    .map((x) => `${ROTULO_SERVICIO[x.serviceId] || x.serviceId}${x.quantity > 1 ? ` × ${x.quantity}` : ''}`)
  const polvo = polvosDe(ticket)
  if (polvo) lista.push(polvo > 1 ? `polvo × ${polvo}` : 'polvo')
  for (const x of ticket.products || []) if (x.id !== 'polvo') lista.push(x.name.toLowerCase())
  return mayuscula(enLista(lista) || (ticket.tip > 0 ? 'propina' : ''))
}

/** Lo mismo, renglón por renglón y con su precio. */
export const renglonesDe = (ticket: Pick<Ticket, 'items' | 'products' | 'tip'>, k: string): Array<[string, number]> => [
  ...[...(ticket.items || [])].sort((a, b) => SERVICIOS.indexOf(a.serviceId) - SERVICIOS.indexOf(b.serviceId))
    .map((x): [string, number] => [`${mayuscula(ROTULO_SERVICIO[x.serviceId] || x.serviceId)}${x.quantity > 1 ? ` × ${x.quantity}` : ''}`, getServicePrice(x.serviceId, k) * x.quantity]),
  ...(ticket.products || []).map((x): [string, number] => [`${x.id === 'polvo' ? 'Polvo' : x.name}${getProductQuantity(x) > 1 ? ` × ${getProductQuantity(x)}` : ''}`, Number(x.amount || 0)]),
  ...(ticket.tip > 0 ? [['Propina', ticket.tip] as [string, number]] : []),
]

export type EstadoCita = 'proxima' | 'servicio' | 'sin-registrar' | 'asistio' | 'falta' | 'cancelada'
/** Una visita dura una hora; pasados 90 minutos sin registro ya no se considera en la silla. */
export const EN_SILLA_MS = 90 * MINUTO
export const estadoCita = (cita: CitaAdmin, ahora: number): EstadoCita => {
  if (cita.status_cita.startsWith('cancelada')) return 'cancelada'
  if (cita.status_cita === 'inasistencia') return 'falta'
  if (cita.visit_registered || cita.status_cita === 'finalizada') return 'asistio'
  const lleva = ahora - Date.parse(cita.inicio)
  return lleva < 0 ? 'proxima' : lleva <= EN_SILLA_MS ? 'servicio' : 'sin-registrar'
}
export const minutosDe = (cita: CitaAdmin, ahora: number): number => Math.max(0, Math.floor((ahora - Date.parse(cita.inicio)) / MINUTO))
const deHoy = () => fasesDelDia(getMexicoDateKey(new Date())).map((x) => x.nombre)
/** Quiénes se reparten la hora: los que se dejaron marcados «para el resto del día» o, si no se marcó nada, todos los de ese día. */
export const turnoDelDia = (fecha: string, marcados?: string[]): string[] => {
  const todos = fasesDelDia(fecha)
  const van = todos.filter((x) => marcados?.includes(x.id))
  return (van.length ? van : todos).map((x) => x.nombre)
}
/** Los barberos siempre en el orden de sus fases. */
export const enOrden = <T,>(lista: T[], id: (x: T) => string): T[] => (
  [...lista].sort((a, b) => (barbero(id(a))?.fase ?? 99) - (barbero(id(b))?.fase ?? 99))
)
/** «Llega en 8 min», «Llega en 2 h 10 min». */
export const faltaPara = (inicio: string, ahora: number): string => {
  const min = Math.max(1, Math.ceil((Date.parse(inicio) - ahora) / MINUTO))
  const h = Math.floor(min / 60)
  return `Llega en ${h ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`}`
}
// La hora de la visita se reparte en partes iguales entre quienes atienden ese día: con tres, 20 minutos cada uno.
export const faseDe = (minutos: number, n = deHoy().length): number => Math.max(0, Math.min(n - 1, Math.floor((minutos * n) / 60)))
export const textoFase = (minutos: number, equipo = deHoy()): string => {
  const quien = equipo[faseDe(minutos, equipo.length)]
  return quien ? `Fase ${faseDe(minutos, equipo.length) + 1}, con ${quien}` : ''
}
export const avanceFases = (minutos: number, n = deHoy().length): number[] => (
  Array.from({ length: Math.max(1, n) }, (_, i) => Math.round(Math.max(0, Math.min(100, ((minutos * n) / 60 - i) * 100))))
)
export const tonoMinutos = (minutos: number): 'bien' | 'aviso' | 'mal' => (minutos > 70 ? 'mal' : minutos > 60 ? 'aviso' : 'bien')

export const SILLAS = {
  silla: 'Silla libre', silla_ocupada: 'Cliente sentado, sin confirmar', silla_amarilla: 'Cliente sentado, confirmó el aviso de las 8 p.m.',
  silla_verde: 'Cliente sentado, confirmó dos horas antes', silla_roja: 'No asistió',
  silla_duda: 'Más de 70 minutos sin registrar, quizá no asistió', silla_atendida: 'Atendido',
  silla_proxima: 'Por venir, sin confirmar', silla_proxima_amarilla: 'Por venir, confirmó el aviso de las 8 p.m.', silla_proxima_verde: 'Por venir, confirmó dos horas antes',
} as const
export type SillaDe = keyof typeof SILLAS
/** Pasados estos minutos sin registrar la visita, es posible que no haya asistido. */
export const DUDA_MIN = 70
/**
 * Amarillo si confirmó el aviso de las 8 p.m., verde si confirmó el de dos horas antes: antes de su hora, la silla sola; ya en servicio, con la persona.
 * Sin confirmar y por venir, silla negra con «?». Atendida, metal blanco con verde; si faltó, roja.
 */
export const sillaDe = (estado: EstadoCita, confirmacion?: CitaAdmin['confirmacion'], minutos = 0): SillaDe => (
  estado === 'falta' ? 'silla_roja' : estado === 'asistio' ? 'silla_atendida' : estado === 'sin-registrar' || (estado === 'servicio' && minutos > DUDA_MIN) ? 'silla_duda'
    : estado === 'proxima' ? (confirmacion === 'dos-horas' ? 'silla_proxima_verde' : confirmacion === 'ocho-pm' ? 'silla_proxima_amarilla' : 'silla_proxima')
    : estado !== 'servicio' ? 'silla' : confirmacion === 'dos-horas' ? 'silla_verde' : confirmacion === 'ocho-pm' ? 'silla_amarilla' : 'silla_ocupada'
)
/** Las del día, en orden y sin las canceladas. */
export const enFila = (citas: CitaAdmin[]): CitaAdmin[] => (
  citas.filter((x) => !x.status_cita.startsWith('cancelada')).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio) || a.id - b.id)
)
/** Cuántas citas ya empezadas van hasta arriba en el inicio. */
export const RECIENTES = 6
/**
 * El orden del inicio, el mismo del POS anterior: hasta arriba las que empezaron más recientemente, que son las que más
 * probablemente se van a registrar; debajo todas las demás, por hora.
 */
export const enInicio = (citas: CitaAdmin[], ahora: number): { recientes: CitaAdmin[]; demas: CitaAdmin[] } => {
  const fila = enFila(citas)
  const recientes = fila.filter((x) => Date.parse(x.inicio) <= ahora).reverse().slice(0, RECIENTES)
  return { recientes, demas: fila.filter((x) => !recientes.includes(x)) }
}

// ---------- agenda del día: citas, horas bloqueadas y huecos libres ----------
/** Los mismos horarios que ofrece el asistente: cada 20 minutos, de 9:00 a. m. a 5:40 p. m., de lunes a viernes. */
export const PASO_MS = 20 * MINUTO
export const PRIMERA_CITA = 9 * 60, ULTIMA_CITA = 17 * 60 + 40
/** Los colores de Google Calendar, por su número. */
export const COLOR_CALENDARIO: Record<string, string> = {
  '1': '#7986cb', '2': '#33b679', '3': '#8e24aa', '4': '#e67c73', '5': '#f6bf26', '6': '#f4511e', '7': '#039be5', '8': '#616161', '9': '#3f51b5', '10': '#0b8043', '11': '#d50000',
}
/** Lo que significa cada color que pone el sistema. Sin número es el color propio del calendario: todavía sin confirmar. */
export const SIGNIFICADOS: Array<[string, string]> = [['', 'Sin confirmar'], ['5', 'Confirmó 8 p.m.'], ['10', 'Confirmó 2 h antes'], ['9', 'Lista de espera'], ['8', 'No contestó'], ['11', 'Inasistencia']]
/** El color de una cita: el del calendario; si no se pudo leer, el que le corresponde por lo que ya se sabe de ella. */
export const colorIdDeCita = (cita: CitaAdmin, evento?: Pick<EventoAgenda, 'colorId'>): string => {
  if (cita.status_cita === 'inasistencia') return '11'
  if (evento) return evento.colorId
  if (cita.confirmacion === 'dos-horas') return '10'
  if (cita.confirmacion === 'ocho-pm') return '5'
  if (cita.sin_respuesta_llamadas) return '8'
  return cita.source?.startsWith('waitlist') ? '9' : ''
}
export type RenglonAgenda =
  | { tipo: 'cita'; a: number; cita: CitaAdmin; colorId: string }
  | { tipo: 'bloqueo'; a: number; hasta: number; titulo: string; colorId: string }
  | { tipo: 'libre'; a: number }
/** El día en orden: cada cita, cada hora bloqueada en el calendario y, si el calendario se pudo leer, cada hueco libre. */
export const agendaDelDia = (fecha: string, citas: CitaAdmin[], agenda?: Agenda | null): RenglonAgenda[] => {
  const eventos = agenda?.calendario ? agenda.eventos : []
  const deCita = new Map(eventos.filter((x) => x.citaId !== null).map((x) => [x.citaId!, x]))
  const vivas = citas.filter((x) => !x.status_cita.startsWith('cancelada'))
  const renglones: RenglonAgenda[] = vivas.map((cita) => ({ tipo: 'cita', a: Date.parse(cita.inicio), cita, colorId: colorIdDeCita(cita, deCita.get(cita.id)) }))
  const ids = new Set(vivas.map((x) => x.id))
  const ocupado = vivas.filter((x) => x.status_cita !== 'inasistencia').map((x) => [Date.parse(x.inicio), Math.max(Date.parse(x.fin) || 0, Date.parse(x.inicio) + PASO_MS)])
  for (const x of eventos) {
    if (x.diaCompleto || !x.inicio || !x.fin) continue
    const a = Date.parse(x.inicio), hasta = Date.parse(x.fin)
    if (x.citaId !== null && ids.has(x.citaId)) {
      // La hora de quien faltó sigue apartada en el calendario.
      ocupado.push([a, hasta])
      continue
    }
    ocupado.push([a, hasta])
    renglones.push({ tipo: 'bloqueo', a, hasta, titulo: x.titulo.replace(/\p{Extended_Pictographic}\uFE0F?/gu, '').trim() || 'Bloqueado', colorId: x.colorId })
  }
  const dia = diaSemana(fecha)
  if (agenda?.calendario && dia !== 0 && dia !== 6) {
    const medianoche = Date.parse(`${fecha}T00:00:00-06:00`)
    for (let m = PRIMERA_CITA; m <= ULTIMA_CITA; m += PASO_MS / MINUTO) {
      const a = medianoche + m * MINUTO
      if (!ocupado.some(([desde, hasta]) => desde < a + PASO_MS && a < hasta)) renglones.push({ tipo: 'libre', a })
    }
  }
  const orden = { cita: 0, bloqueo: 1, libre: 2 }
  return renglones.sort((x, y) => x.a - y.a || orden[x.tipo] - orden[y.tipo])
}

// ---------- lista de espera: el bot avisa de cinco en cinco, por orden de llegada, cada 10 minutos ----------
export const POR_GRUPO = 5
export const CADA_GRUPO_MS = 10 * MINUTO
export const esperando = (x: WaitlistCliente) => x.status === 'waiting' || x.status === 'notified'
/** «2026-12-31T17:00» → la hora de esa cita. */
export const horaDeLugar = (llave: string): string => hora(`${llave.slice(0, 10)}T${llave.slice(11, 16)}:00-06:00`)
export interface EnCola { x: WaitlistCliente; turno: number | null; estado: 'espera' | 'agendo' | 'fuera'; texto: string }
/** Una sola fila, por orden de llegada: quienes esperan y quienes ya agendaron. Los que se salieron van al final. */
export const colaDe = (clientes: WaitlistCliente[]): EnCola[] => {
  let turno = 0
  const lista = clientes.map((x): EnCola => {
    const tomada = x.offered_times.find((o) => o.customerResponse === 'booked' || o.bookedAt)
    if (esperando(x)) {
      const o = x.offered_times[x.offered_times.length - 1]
      const aviso = hora(o?.notifiedAt)
      return { x, turno: ++turno, estado: 'espera', texto: o?.customerResponse === 'wait_other' ? `Dejó pasar la hora de las ${horaDeLugar(o.slotKey)}` : aviso ? `Avisado a las ${aviso}` : '' }
    }
    if (x.agendo || x.status === 'booked_other') return { x, turno: null, estado: 'agendo', texto: tomada && horaDeLugar(tomada.slotKey) ? `Tomó la cita de las ${horaDeLugar(tomada.slotKey)}` : 'Ya agendó' }
    return { x, turno: null, estado: 'fuera', texto: x.status === 'cancelled' ? 'Salió de la lista' : 'Venció' }
  })
  return [...lista.filter((x) => x.estado !== 'fuera'), ...lista.filter((x) => x.estado === 'fuera')]
}
/** Cómo va un día: quiénes siguen esperando, quiénes consiguieron lugar, quiénes salieron y cuántas horas se han ofrecido. */
export const resumenEspera = (clientes: WaitlistCliente[]) => {
  const cola = colaDe(clientes)
  const de = (e: EnCola['estado']) => cola.filter((q) => q.estado === e).length
  return { cola, esperan: de('espera'), agendaron: de('agendo'), salieron: de('fuera'), ofrecidas: new Set(clientes.flatMap((x) => x.offered_times.map((o) => o.slotKey))).size }
}
export interface Oferta { llave: string; hora: string; que: string; cuando: string; tono: 'verde' | 'ambar' | 'gris' }
const RESPUESTA: Record<string, string> = { wait_other: 'La dejó pasar', slot_taken: 'Ya la habían tomado', left_waitlist: 'Salió de la lista' }
/** Las horas que se le ofrecieron a alguien y qué contestó, de la más reciente a la más antigua. */
export const ofertasDe = (x: WaitlistCliente): Oferta[] => x.offered_times.map((o): Oferta => {
  const tomo = o.customerResponse === 'booked' || Boolean(o.bookedAt)
  const que = tomo ? 'La tomó' : RESPUESTA[o.customerResponse || ''] || (o.deliveryStatus === 'send_unconfirmed' || o.deliveryStatus === 'id_link_failed' ? 'Aviso sin confirmar' : 'Avisado, sin respuesta')
  const cuando = (tomo ? o.bookedAt : '') || (o.customerResponse ? o.respondedAt : '') || o.notifiedAt || ''
  return { llave: o.slotKey, hora: horaDeLugar(o.slotKey), que, cuando, tono: tomo ? 'verde' : o.customerResponse ? 'gris' : 'ambar' }
}).reverse()
/** «Hoy, 9:12 a.m.» o «Martes 29 de diciembre, 6:40 p.m.». */
export const momento = (iso: string | null | undefined, hoy: string): string => {
  const ms = Date.parse(iso || '')
  return Number.isFinite(ms) ? `${dicho(getMexicoDateKey(new Date(ms)), hoy)}, ${hora(ms)}` : ''
}
/** «Se anotó hoy, 9:12 a.m.» o «Se anotó el martes 29 de diciembre, 6:40 p.m.». */
export const seAnoto = (iso: string | null | undefined, hoy: string): string => {
  const m = momento(iso, hoy)
  return m ? `Se anotó ${/^(Hoy|Ayer)/.test(m) ? '' : 'el '}${minuscula(m)}` : ''
}
export interface HoraLibre { hora: string; llave: string; desde: number; ultimo: number; grupos: Array<number | null> }
/** La hora que se está ofreciendo en este momento, si hay una: la última avisada, futura y sin tomar. */
export const horaLibre = (clientes: WaitlistCliente[], ahora: number): HoraLibre | null => {
  const avisos = clientes.flatMap((x) => x.offered_times.map((o) => ({ ...o, en: Date.parse(o.notifiedAt || '') }))).filter((o) => Number.isFinite(o.en))
  if (!avisos.length) return null
  const ultimo = avisos.reduce((a, b) => (b.en > a.en ? b : a))
  const inicio = Date.parse(`${ultimo.slotKey.slice(0, 10)}T${ultimo.slotKey.slice(11, 16)}:00-06:00`)
  const misma = avisos.filter((o) => o.slotKey === ultimo.slotKey)
  const tomada = misma.some((o) => o.customerResponse === 'booked' || o.customerResponse === 'slot_taken' || o.bookedAt)
  if (tomada || !(inicio > ahora) || ahora - ultimo.en > CADA_GRUPO_MS + 2 * MINUTO) return null
  const enEspera = clientes.filter(esperando)
  const grupos: Array<number | null> = []
  for (let i = 0; i < enEspera.length; i += POR_GRUPO) {
    const veces = enEspera.slice(i, i + POR_GRUPO).flatMap((x) => x.offered_times.filter((o) => o.slotKey === ultimo.slotKey).map((o) => Date.parse(o.notifiedAt || ''))).filter(Number.isFinite)
    grupos.push(veces.length ? Math.min(...veces) : null)
  }
  return { hora: hora(inicio), llave: ultimo.slotKey, desde: Math.min(...misma.map((o) => o.en)), ultimo: ultimo.en, grupos }
}

// ---------- registros ----------
export interface DiaRegistro { fecha: string; ventas: number; umbra: number; gastos: number; tickets: number }
export interface Registros {
  resumen: FinancialSummary
  cuenta: Record<string, number>
  gastos: Array<Expense & { nombre: string }>
  tickets: Ticket[]
  dias: DiaRegistro[]
}
const resumenDe = (fecha: string, record: DailyRecord | undefined, retardos: RetardoBarbero[]) => (
  calculateFinancialSummary(record ? [{ date: fecha, record }] : [], retardos.filter((x) => x.attendanceDate === fecha))
)
export const registrosDe = (records: Record<string, DailyRecord>, retardos: RetardoBarbero[], a: string, b: string): Registros => {
  const fechas = Object.keys(records).filter((k) => k >= a && k <= b).sort()
  const cuenta: Record<string, number> = Object.fromEntries([...SERVICIOS, 'polvo'].map((x) => [x, 0]))
  const tickets: Ticket[] = []
  const gastos: Registros['gastos'] = []
  for (const k of fechas) {
    for (const t of records[k].tickets || []) {
      tickets.push({ ...t, date: k })
      for (const x of t.items || []) cuenta[x.serviceId] = (cuenta[x.serviceId] || 0) + Number(x.quantity || 0)
      cuenta.polvo += polvosDe(t)
    }
    for (const x of records[k].expenses || []) gastos.push({ ...x, date: k, nombre: getExpenseDisplayName(x) })
  }
  const enRango = retardos.filter((x) => x.attendanceDate >= a && x.attendanceDate <= b)
  return {
    resumen: calculateFinancialSummary(fechas.map((k) => ({ date: k, record: records[k] })), enRango),
    cuenta, gastos, tickets,
    dias: fechas.map((k) => {
      const r = resumenDe(k, records[k], retardos)
      return { fecha: k, ventas: r.totalIncome, umbra: r.managerGrossUtility, gastos: r.expenses, tickets: r.ticketCount }
    }),
  }
}

export interface Barra { etiqueta: string; texto: string; valor: number; tickets: number }
const HORA_24 = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hourCycle: 'h23' })
/** Un día, por hora; hasta mes y medio, por día; hasta medio año, por semana; y de ahí en adelante, por mes. */
export const barrasDe = (r: Pick<Registros, 'dias' | 'tickets'>, a: string, b: string): { titulo: string; barras: Barra[] } => {
  if (a === b) {
    const de = r.tickets.map((t) => {
      const ms = [t.appointmentStart, t.timestamp].map((x) => Date.parse(x || '')).find(Number.isFinite)
      return { h: ms === undefined ? 12 : Number(HORA_24.format(ms)), valor: calculateTicketTotal(t, a) }
    })
    if (!de.length) return { titulo: 'Ventas por hora', barras: [] }
    const ini = Math.min(...de.map((x) => x.h))
    const cuantas = Math.max(...de.map((x) => x.h)) - ini + 1
    const cada = cuantas <= 6 ? 1 : cuantas <= 12 ? 2 : 3
    return {
      titulo: 'Ventas por hora',
      barras: Array.from({ length: cuantas }, (_, i) => {
        const suyos = de.filter((x) => x.h === ini + i)
        return { etiqueta: i % cada ? '' : horaDoce(`${ini + i}:00`).replace(':00', ''), texto: `${horaDoce(`${ini + i}:00`)} a ${horaDoce(`${ini + i + 1}:00`)}`, valor: suyos.reduce((n, x) => n + x.valor, 0), tickets: suyos.length }
      }),
    }
  }
  const total = Math.round((fecha(b).getTime() - fecha(a).getTime()) / 86_400_000) + 1
  const modo = total <= 45 ? 'día' : total <= 190 ? 'semana' : 'mes'
  const inicio = (k: string) => { const x = modo === 'día' ? k : modo === 'mes' ? `${k.slice(0, 7)}-01` : lunesDe(k); return x < a ? a : x }
  const barras = new Map<string, Barra>()
  let mes = ''
  for (let k = a, i = 0; k <= b; k = masDias(k, 1)) {
    const ini = inicio(k)
    if (barras.has(ini)) continue
    const nuevo = ini.slice(0, 7) !== mes
    mes = ini.slice(0, 7)
    const fin = masDias(lunesDe(ini), 6)
    barras.set(ini, {
      // Con muchas barras solo se rotulan algunas: cada siete días, o la primera semana de cada mes.
      etiqueta: modo === 'día' ? (total <= 10 ? abreviado(ini) : i % 7 ? '' : String(partes(ini)[2])) : modo === 'semana' && !nuevo ? '' : MESES[partes(ini)[1] - 1].slice(0, 3),
      texto: modo === 'día' ? completa(ini) : modo === 'mes' ? mesLargo(mes) : `${textoRango(ini, fin > b ? b : fin)} de ${(fin > b ? b : fin).slice(0, 4)}`,
      valor: 0, tickets: 0,
    })
    i += 1
  }
  for (const d of r.dias) { const x = barras.get(inicio(d.fecha)); if (x) { x.valor += d.ventas; x.tickets += d.tickets } }
  return { titulo: `Ventas por ${modo}`, barras: [...barras.values()] }
}

export const precioServicio = (id: string, k: string) => getServicePrice(id, k)

// ---------- ventas de productos ----------
export interface VentaDeProducto { ticket: Ticket & { date: string }; nombre: string; monto: number; /** Se vendió solo, sin visita. */ sola: boolean }
/** Los productos vendidos, del más reciente al más antiguo; también los que se cobraron dentro de una visita. */
export const ventasDeProductos = (records: Record<string, DailyRecord>): VentaDeProducto[] => (
  Object.keys(records).sort().reverse().flatMap((k) => (
    (records[k].tickets || []).filter((t) => t.products?.length)
      .map((t) => ({
        ticket: { ...t, date: k }, nombre: queSeHizo({ items: [], products: t.products, tip: 0 }),
        monto: t.products.reduce((n, x) => n + Number(x.amount || 0), 0), sola: !t.items?.length && !t.tip && !t.appointmentId,
      }))
      .sort((x, y) => (Date.parse(y.ticket.timestamp || '') || 0) - (Date.parse(x.ticket.timestamp || '') || 0))
  ))
)

// ---------- gastos ----------
export interface MesDeGastos { mes: string; total: number; lista: Expense[] }
/** Del más nuevo al más viejo, juntos por mes. */
export const gastosDe = (records: Record<string, DailyRecord>, a: string, b: string): MesDeGastos[] => {
  const meses: MesDeGastos[] = []
  for (const k of Object.keys(records).filter((x) => x >= a && x <= b && records[x].expenses?.length).sort().reverse()) {
    let m = meses[meses.length - 1]
    if (m?.mes !== k.slice(0, 7)) meses.push(m = { mes: k.slice(0, 7), total: 0, lista: [] })
    for (const x of [...records[k].expenses].reverse()) { m.lista.push({ ...x, date: k }); m.total += Number(x.amount) || 0 }
  }
  return meses
}
/** Día completo y hora. Si se anotó otro día, la hora no es la del gasto y no se muestra. */
export const cuandoFue = (x: Pick<Expense, 'date' | 'timestamp'>): string => (
  x.timestamp && !Number.isNaN(Date.parse(x.timestamp)) && getMexicoDateKey(x.timestamp) === x.date ? `${completa(x.date)}, ${hora(x.timestamp)}` : completa(x.date)
)

// ---------- gastos frecuentes ----------
const llano = (texto: string) => texto.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
export const mismoConcepto = (a: string, b: string) => llano(a) === llano(b)
export const coincide = (texto: string, busqueda: string) => llano(texto).includes(llano(busqueda))
/** Los guardados a mano y, después, los que más se repiten en los últimos cuatro meses. */
export const frecuentes = (records: Record<string, DailyRecord>, hoy: string, guardados: string[], quitados: string[]): string[] => {
  const desde = masDias(hoy, -120)
  const veces = new Map<string, { nombre: string; n: number }>()
  for (const [k, r] of Object.entries(records)) {
    if (k < desde) continue
    for (const x of r.expenses || []) {
      const nombre = getExpenseDisplayName(x).trim()
      if (!nombre || nombre.length > 24 || nombre === 'Compra de inventario') continue
      const previo = veces.get(llano(nombre))
      veces.set(llano(nombre), { nombre: mayuscula(nombre), n: (previo?.n || 0) + 1 })
    }
  }
  const repetidos = [...veces.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre)).map((x) => x.nombre)
  const lista: string[] = []
  for (const x of [...guardados, ...repetidos]) if (!lista.some((y) => mismoConcepto(x, y)) && !quitados.some((y) => mismoConcepto(x, y))) lista.push(x)
  return lista.slice(0, 10)
}

export const fechaDeCita = (cita: Pick<CitaAdmin, 'inicio'>) => getMexicoDateKey(cita.inicio)

// ---------- limpieza ----------
export interface TurnoLimpieza { barber: string; tasks: string[]; por?: string }
/** Si alguien falta ese día, sus tareas pasan a quien no tenía; si todos tienen, a quien tiene menos. */
export const cubrirLimpieza = (turno: TurnoLimpieza[], equipo: string[], presentes: string[]): TurnoLimpieza[] => {
  const estan = turno.filter((x) => presentes.includes(x.barber)).map((x) => ({ ...x, tasks: [...x.tasks] }))
  for (const x of turno.filter((y) => !presentes.includes(y.barber))) {
    const libre = equipo.find((id) => presentes.includes(id) && !estan.some((y) => y.barber === id))
    if (libre) { estan.push({ ...x, tasks: [...x.tasks], barber: libre, por: x.barber }); continue }
    const menos = [...estan].sort((a, b) => a.tasks.length - b.tasks.length)[0]
    if (!menos) return turno
    menos.tasks.push(...x.tasks.filter((t) => !menos.tasks.includes(t)))
    menos.por = x.barber
  }
  return estan
}
/** Los lunes y jueves que vienen (hoy incluido), con el turno de siempre. */
export const turnosDeLimpieza = (hoy: string, semanas: number): Array<{ fecha: string; quienes: TurnoLimpieza[] }> => (
  getCleaningRotationWeeks(hoy, semanas, (k) => fasesDelDia(k).map((x) => x.id)).flatMap((s) => [
    { fecha: s.mondayDate, quienes: s.monday as TurnoLimpieza[] }, { fecha: s.thursdayDate, quienes: [s.thursday] as TurnoLimpieza[] },
  ]).filter((x) => x.fecha >= hoy)
)
/** A quién le toca limpiar hoy y no está entre los que siguen. */
export const faltanEnLimpieza = (hoy: string, presentes: string[] | undefined): string[] => {
  const turno = turnosDeLimpieza(hoy, 1).find((x) => x.fecha === hoy)
  return turno && presentes?.length ? turno.quienes.map((x) => x.barber).filter((id) => !presentes.includes(id)) : []
}
/** Cómo queda la limpieza con quienes siguen. */
export const repartoLimpieza = (nombres: string[]): string => (
  nombres.length === 1 ? `Limpieza: ${nombres[0]} la hará completa.`
    : nombres.length === 2 ? `Limpieza: ${enLista(nombres)}, los dos cada lunes y uno cada jueves.`
      : `Limpieza: se turnan ${enLista(nombres)}.`
)
