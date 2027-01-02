import { esAdmin, getAdminPin } from './adminAuth.ts'
import { notificarCierreGerente, pareceTelefono } from './gerente.ts'
import type {
  ClienteResumen,
  ClientePerfil,
  Agenda, CitaAdmin,
  ListaResponse,
  RetardoBarbero,
  Barbero,
  BarberId,
  Ticket,
  ChatView,
  ChatInboxItem,
  ChatInboxFilter,
  ChatAttentionSummary,
  ChatAppointmentAttention,
  ChatMessage,
} from '../types'
import type { FinancialSummary } from './calculations'

const API_BASE = '/api/admin'

function requireAdminContactAccess() {
  if (!esAdmin()) {
    throw new Error('Esta consulta solo está disponible para administración.')
  }
}

function requireGerenteNameOnlyFilter(params: { cliente?: string; nombre?: string; fecha?: string }) {
  if (esAdmin()) return
  if (params.cliente || pareceTelefono(params.nombre || '') || pareceTelefono(params.fecha || '')) {
    throw new Error('El gerente solo puede filtrar citas por nombre registrado.')
  }
}

interface QueryParams {
  [key: string]: string | number | undefined
}

const qs = (params: QueryParams): string => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
  return parts.length ? `?${parts.join('&')}` : ''
}

async function request<T>(path: string, method: string = 'GET', body?: unknown): Promise<T> {
  const pin = getAdminPin()
  if (!pin) throw new Error('Sesión de administrador no iniciada')
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      ...(body === undefined || isFormData ? {} : { 'Content-Type': 'application/json' }),
      'x-umbra-pin': pin,
    },
    body: body !== undefined ? isFormData ? body : JSON.stringify(body) : undefined,
  })

  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }

  if (!res.ok) {
    const payload = data as {
      error?: string
      code?: string
      error_code?: string
      confirmationRequired?: boolean
      ventana?: { desde: string; hasta: string } | null
    } | null
    if (payload?.error_code === 'fuera_de_horario') {
      notificarCierreGerente(payload)
    }
    const message = payload?.error || `Error (${res.status})`
    const error = new Error(message) as Error & {
      confirmationRequired?: boolean
      status?: number
      code?: string
      errorCode?: string
      ventana?: { desde: string; hasta: string } | null
    }
    error.status = res.status
    if (payload?.confirmationRequired === true) {
      error.confirmationRequired = true
    }
    if (payload?.code) error.code = payload.code
    if (payload?.error_code) error.errorCode = payload.error_code
    if (payload?.ventana) error.ventana = payload.ventana
    throw error
  }
  return data as T
}

// ---- Clientes ----
export const getClientes = (params: { search?: string; page?: number; limit?: number } = {}) => {
  requireAdminContactAccess()
  return request<ListaResponse<ClienteResumen>>(`/clientes${qs(params)}`)
}

export const getCliente = (telefono: string) => {
  requireAdminContactAccess()
  return request<ClientePerfil>(`/clientes/${encodeURIComponent(telefono)}`)
}

export const banearCliente = (telefono: string, motivo: string) => {
  requireAdminContactAccess()
  return request<{ ok: boolean; estado: string }>(`/clientes/${encodeURIComponent(telefono)}/ban`, 'POST', { motivo })
}

export const desbanearCliente = (telefono: string) => {
  requireAdminContactAccess()
  return request<{ ok: boolean; estado: string }>(`/clientes/${encodeURIComponent(telefono)}/unban`, 'POST', {})
}

export interface AjusteInasistenciasResult {
  ok: boolean
  changed: boolean
  inasistencias: number
  estado: string
  banAplicado?: boolean
  banRevertido?: boolean
  notificationSyncPending?: boolean
  mensaje: string
}

export const ajustarInasistencias = (telefono: string, inasistencias: number, motivo: string) => {
  requireAdminContactAccess()
  return request<AjusteInasistenciasResult>(`/clientes/${encodeURIComponent(telefono)}/inasistencias`, 'POST', {
    inasistencias, motivo,
  })
}

// ---- Citas ----
export const getCitas = (params: { filtro?: string; estado?: string; cliente?: string; nombre?: string; page?: number; limit?: number } = {}) => {
  requireGerenteNameOnlyFilter(params)
  return request<ListaResponse<CitaAdmin>>(`/citas${qs(params)}`)
}

export const getCitasHoy = (params: { page?: number; limit?: number } = {}) =>
  request<ListaResponse<CitaAdmin>>(`/citas${qs({ filtro: 'hoy', ...params })}`)

export const getCitasPorFecha = (fecha: string, params: { page?: number; limit?: number; nombre?: string } = {}) => {
  requireGerenteNameOnlyFilter({ ...params, fecha })
  return request<ListaResponse<CitaAdmin>>(`/citas${qs({ fecha, ...params })}`)
}

export const getAgenda = (fecha: string) => request<Agenda>(`/agenda${qs({ fecha })}`)

export const getCitasCliente = (telefono: string, params: { page?: number; limit?: number } = {}) => {
  requireAdminContactAccess()
  return request<ListaResponse<CitaAdmin>>(`/clientes/${encodeURIComponent(telefono)}/citas${qs(params)}`)
}

export const getCita = (id: number) => request<CitaAdmin>(`/citas/${id}`)

export const getChatPorCita = (citaId: number, before?: number) =>
  request<ChatView & { citaId: number; ventana?: { desde: string; hasta: string }; servidorAhora?: string }>(
    `/chat/cita/${citaId}${qs({ before })}`,
  )

export const enviarChatPorCita = (citaId: number, content: string) =>
  request<{ ok: boolean; message?: ChatMessage | null; warning?: string }>(
    `/chat/cita/${citaId}/mensajes`, 'POST', { content },
  )

export type ChatReference = { citaId: number } | { telefono: string }
export type ChatAiAction = 'mejorar' | 'tono' | 'corregir' | 'sugerir' | 'resumir' | 'preguntar'
export type ChatAiTone = 'Profesional' | 'Casual' | 'Directo' | 'Seguro' | 'Amable'
export interface ChatAiRequest {
  accion: ChatAiAction
  tono?: ChatAiTone
  texto?: string
  pregunta?: string
}
export interface ChatAiResponse {
  resultado: string
  restantes: number
}

function chatReferencePath(reference: ChatReference, suffix: string) {
  if ('citaId' in reference) {
    if (!Number.isSafeInteger(reference.citaId) || reference.citaId <= 0) {
      throw new Error('El ID de la cita no es válido.')
    }
    return `/chat/cita/${reference.citaId}/${suffix}`
  }
  requireAdminContactAccess()
  return `/chat/${encodeURIComponent(reference.telefono)}/${suffix}`
}

export const solicitarAyudaIA = (reference: ChatReference, input: ChatAiRequest) =>
  request<ChatAiResponse>(chatReferencePath(reference, 'ia'), 'POST', input)

export const enviarArchivoChat = (reference: ChatReference, file: File, caption = '') => {
  const form = new FormData()
  form.append('file', file, file.name)
  if (caption.trim()) form.append('caption', caption.trim())
  return request<{ ok: boolean; message: ChatMessage | null; warning?: string }>(
    chatReferencePath(reference, 'archivos'),
    'POST',
    form,
  )
}

export const getChatAttachment = async (
  reference: ChatReference,
  messageId: number,
  index: number,
  range?: string,
) => {
  if (!Number.isSafeInteger(messageId) || messageId <= 0
    || !Number.isSafeInteger(index) || index < 0) {
    throw new Error('La referencia del archivo no es válida.')
  }
  const pin = getAdminPin()
  if (!pin) throw new Error('Sesión de administrador no iniciada')
  const path = chatReferencePath(reference, `adjuntos/${messageId}/${index}`)
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'x-umbra-pin': pin, ...(range ? { Range: range } : {}) },
  })
  if (!response.ok) {
    let payload: { error?: string; error_code?: string; code?: string } = {}
    try {
      payload = await response.json() as typeof payload
    } catch {
      // El servidor puede responder sin JSON si la transferencia se interrumpe.
    }
    if (payload.error_code === 'fuera_de_horario') notificarCierreGerente(payload)
    throw new Error(payload.error || `No se pudo cargar el archivo (${response.status}).`)
  }
  return response.blob()
}

export const registrarVisita = (date: string, ticket: Ticket, applyBarberSelectionToDay = false) =>
  request<{ ok: boolean; ticket: Ticket; visitId: number; alreadyRegistered?: boolean; barberSelectionDefault?: Ticket['participatingBarbers'] }>(
    '/visitas', 'POST', { date, ticket, applyBarberSelectionToDay }
  )

export interface VisitDeletionResult {
  ok: boolean
  ticketId: string
  voidedAt: string
  voidedBy: 'admin' | 'gerente'
  appointmentStatus?: 'pendiente' | 'finalizada' | 'inasistencia' | null
  statusSyncPending?: boolean
  noShowNotificationSent?: boolean
  noShowCalendarColorApplied?: boolean
}

export const deshacerVisita = (ticketId: string, confirmAfterTwoHours = false) =>
  request<VisitDeletionResult>(
    `/visitas/${encodeURIComponent(ticketId)}`, 'DELETE', {
      reason: confirmAfterTwoHours
        ? 'Registro de visita eliminado con confirmación después de dos horas'
        : 'Registro de visita eliminado desde el POS',
      confirmAfterTwoHours,
    }
  )

export const corregirVisita = (ticketId: string, ticket: Ticket, applyBarberSelectionToDay = false) =>
  request<{ ok: boolean; ticket: Ticket; barberSelectionDefault?: Ticket['participatingBarbers'] }>(
    `/visitas/${encodeURIComponent(ticketId)}`, 'PUT', { ticket, applyBarberSelectionToDay }
  )

export const cancelarCita = (id: number) =>
  request<{ ok: boolean; cancelada: boolean; calendario: { eliminado: boolean; motivo?: string | null }; mensaje: string }>(
    `/citas/${id}/cancelar`,
    'POST'
  )

export interface AttendanceCorrectionResult {
  ok: boolean
  changed: boolean
  status_cita: 'pendiente' | 'finalizada' | 'inasistencia'
  inasistencias?: number
  estado_cliente?: string
  ticketVoidedId?: string | null
  visitId?: number | null
  ticket?: Ticket
  barberSelectionDefault?: Ticket['participatingBarbers']
  automaticBanApplied?: boolean
  automaticBanReversed?: boolean
  correctedAt?: string
  notificationQueued?: boolean
  statusSyncPending?: boolean
  apologyStatus?: string
  mensaje: string
}

export const corregirAsistencia = async (
  id: number,
  status: 'finalizada' | 'inasistencia',
  motivo: string,
  ticket?: Ticket,
  applyBarberSelectionToDay = false,
): Promise<AttendanceCorrectionResult> => {
  const body = {
    status,
    motivo,
    ...(ticket ? {ticket} : {}),
    ...(applyBarberSelectionToDay ? {applyBarberSelectionToDay: true} : {}),
  }

  try {
    return await request<AttendanceCorrectionResult>(`/citas/${id}/corregir-asistencia`, 'POST', body)
  } catch (cause) {
    const statusCode = (cause as {status?: number} | null)?.status
    if (statusCode !== 404 || status !== 'finalizada' || !ticket) throw cause

    // Older production APIs don't expose the dedicated correction route, but
    // their visit endpoint already registers the ticket and corrects no-shows.
    const legacyResult = await request<{
      ok: boolean
      alreadyRegistered?: boolean
      visitId: number
      ticket: Ticket
      barberSelectionDefault?: Ticket['participatingBarbers']
    }>('/visitas', 'POST', {
      date: ticket.date,
      ticket: {...ticket, appointmentId: id},
      correctionReason: motivo,
      applyBarberSelectionToDay,
    })

    return {
      ok: true,
      changed: true,
      status_cita: 'finalizada',
      visitId: legacyResult.visitId,
      ticket: legacyResult.ticket,
      ...(Array.isArray(legacyResult.barberSelectionDefault)
        ? {barberSelectionDefault: legacyResult.barberSelectionDefault}
        : {}),
      mensaje: legacyResult.alreadyRegistered
        ? 'La visita ya estaba registrada y se corrigió la inasistencia.'
        : 'La visita se registró y corrigió la inasistencia.',
    }
  }
}

// ---- Waitlist ----
export interface WaitlistCliente {
  id: string
  telefono?: string
  nombre: string | null
  status: string
  stored_status?: string
  offered_time: string | null
  offered_times: Array<{
    time: string
    slotKey: string
    notifiedAt?: string
    deliveryStatus?: 'sending' | 'accepted' | 'send_unconfirmed' | 'id_link_failed' | string
    customerResponse?: 'wait_other' | 'slot_taken' | 'booked' | 'left_waitlist' | string
    bookedAt?: string
    respondedAt?: string
  }>
  notified_at?: string | null
  /** Cuándo se anotó. */
  anotado?: string | null
  latest_offer_delivery_status?: string | null
  notification_accepted?: boolean
  agendo?: boolean | null
}

export interface WaitlistDia {
  date: string
  label: string
  dateLabel: string
  count: number
  activeCount: number
  historyCount?: number
  agendados?: number
  clients: WaitlistCliente[]
}

export const getWaitlist = () => request<{ ok: boolean; days: WaitlistDia[] }>('/waitlist')

// ---- Retardos de barberos (admin y gerente) ----
export interface RetardoPreview extends Omit<RetardoBarbero, 'id' | 'registeredBy' | 'registeredAt'> {
  ok: boolean
  eligible: boolean
  alreadyRegistered: boolean
  registeredBy: 'admin' | 'gerente'
  message: string
}

export const getRetardos = (params: { from?: string; to?: string; barberId?: BarberId } = {}) =>
  request<{ data: RetardoBarbero[] }>(`/retardos${qs(params)}`)

export interface DailyUmbraFinancialTotal {
  date: string
  umbraIncome: number
  expenses: number
}

export type FinancialPeriodsResponse =
  | { date: string; day: FinancialSummary; week: FinancialSummary; month: FinancialSummary;
      daily?: DailyUmbraFinancialTotal[] }
  | { date: string; barberEarnings: Record<string, number> }

export interface FinancialRangeResponse {
  from: string
  to: string
  summary: FinancialSummary
  daily?: DailyUmbraFinancialTotal[]
}

export const getFinancialPeriods = (date: string, includeDaily = false) =>
  request<FinancialPeriodsResponse>(
    `/financial-summary${qs({ date, daily: includeDaily ? 'true' : undefined })}`
  )

export const getFinancialRange = (from: string, to: string, includeDaily = false) =>
  request<FinancialRangeResponse>(
    `/financial-summary${qs({ from, to, daily: includeDaily ? 'true' : undefined })}`
  )

export const previsualizarRetardo = (
  barberId: BarberId, arrivalTime: string, attendanceDate?: string, excludeId?: number
) => request<RetardoPreview>('/retardos/preview', 'POST', {
  barberId, arrivalTime, ...(attendanceDate ? {attendanceDate} : {}), ...(excludeId ? {excludeId} : {}),
})

export const registrarRetardo = (barberId: BarberId, arrivalTime: string) =>
  request<{ ok: boolean; retardo: RetardoBarbero }>('/retardos', 'POST', {
    barberId, arrivalTime, confirmed: true,
  })

export const deshacerRetardo = (id: number) =>
  request<{ ok: boolean; id: number; voidedBy: 'admin' | 'gerente'; voidedAt: string }>(
    `/retardos/${id}`, 'DELETE', { reason: 'Registro deshecho desde el POS' }
  )

export const corregirRetardo = (id: number, arrivalTime: string) =>
  request<{ok: boolean; retardo: RetardoBarbero}>(`/retardos/${id}`, 'PUT', {arrivalTime})

// ---- Chat con clientes (el servidor habla con Chatwoot; el navegador nunca) ----
export const getChatInbox = (
  page = 1,
  params: { query?: string; filter?: ChatInboxFilter; fresco?: boolean } = {},
) => {
  if (!esAdmin() && pareceTelefono(params.query || '')) {
    throw new Error('El gerente solo puede buscar por nombre registrado.')
  }
  // Sin `fresco` el servidor contesta al instante con lo último que sabe; `actualizando` indica que ya viene lo nuevo.
  return request<{ items: ChatInboxItem[]; page: number; hasMore: boolean; actualizando?: boolean }>(
    `/chat${qs({ page, q: params.query?.trim(), filtro: params.filter, fresco: params.fresco ? 1 : undefined })}`,
  )
}

export const abrirEventosChat = (signal: AbortSignal) => {
  const pin = getAdminPin()
  if (!pin) throw new Error('Sesión de administrador no iniciada')
  return fetch(`${API_BASE}/chat/eventos`, {
    headers: { Accept: 'text/event-stream', 'x-umbra-pin': pin },
    signal,
  })
}

export const marcarChatInboxAtendido = (item: Pick<ChatInboxItem, 'conversationId' | 'citaId'>) => {
  if (!esAdmin()) {
    if (!Number.isSafeInteger(item.citaId) || Number(item.citaId) <= 0) {
      throw new Error('Se requiere una cita elegible para atender este chat.')
    }
    return request<{ ok: boolean }>(`/chat/cita/${item.citaId}/atendida`, 'POST', {})
  }
  if (!Number.isSafeInteger(item.conversationId) || item.conversationId <= 0) {
    throw new Error('El ID de conversación no es válido.')
  }
  return request<{ ok: boolean }>(`/chat/${item.conversationId}/atendida`, 'POST', {})
}

export const deshacerChatInboxAtendido = (item: Pick<ChatInboxItem, 'conversationId' | 'citaId'>) => {
  if (!esAdmin()) {
    if (!Number.isSafeInteger(item.citaId) || Number(item.citaId) <= 0) {
      throw new Error('Se requiere una cita elegible para actualizar este chat.')
    }
    return request<{ ok: boolean }>(`/chat/cita/${item.citaId}/atendida`, 'DELETE')
  }
  if (!Number.isSafeInteger(item.conversationId) || item.conversationId <= 0) {
    throw new Error('El ID de conversación no es válido.')
  }
  return request<{ ok: boolean }>(`/chat/${item.conversationId}/atendida`, 'DELETE')
}

export const getChatAttention = () => {
  requireAdminContactAccess()
  return request<ChatAttentionSummary>('/chat/atencion')
}

export const getChatAppointmentAttention = () =>
  request<ChatAppointmentAttention[]>('/chat/atencion/citas')

export const markChatAppointmentAttended = (citaId: number) => {
  if (!Number.isSafeInteger(citaId) || citaId <= 0) {
    throw new Error('El ID de la cita no es válido.')
  }
  return request<{ok: boolean}>(`/chat/cita/${citaId}/atendida`, 'POST', {})
}

export const getChat = (telefono: string, before?: number) => {
  requireAdminContactAccess()
  return request<ChatView>(`/chat/${encodeURIComponent(telefono)}${qs({ before })}`)
}

export const enviarMensajeChat = (telefono: string, content: string) => {
  requireAdminContactAccess()
  return request<{ ok: boolean; message: ChatMessage | null; warning?: string }>(
    `/chat/${encodeURIComponent(telefono)}/mensajes`, 'POST', { content }
  )
}

// ---- Barberos (solo administrador) ----
export interface DatosBarbero { nombre?: string; telefono?: string; pais?: string; gerente?: boolean; conserva?: number; fase?: number }
const deBarbero = (id: BarberId) => `/barberos/${encodeURIComponent(id)}`
export const agregarBarbero = (datos: DatosBarbero) => request<{ barbero: Barbero }>('/barberos', 'POST', datos)
export const editarBarbero = (id: BarberId, datos: DatosBarbero) => request<{ barbero: Barbero }>(deBarbero(id), 'PUT', datos)
/** Se va en este momento (`ya`) o al terminar el día elegido, que puede ser más adelante. */
export const darDeBajaBarbero = (id: BarberId, cuando: { ya: true } | { ultimoDia: string }) => request<{ barbero: Barbero }>(`${deBarbero(id)}/baja`, 'POST', cuando)
export const darDeAltaBarbero = (id: BarberId) => request<{ barbero: Barbero }>(`${deBarbero(id)}/alta`, 'POST', {})

// ---- Inventario y fallas de herramientas (admin y gerente) ----
export type Destino = 'uso' | 'venta'
export interface ArticuloInventario {
  id: string
  nombre: string
  grupo: 'trabajo' | 'limpieza'
  /** null mientras nadie haya contado cuántos hay. */
  existencias: Array<{ destino: Destino; cantidad: number | null; actualizado: string | null; minimo: number; bajo: boolean }>
}
export interface MovimientoInventario {
  id: number
  item: string
  destino: Destino
  tipo: 'conteo' | 'entrada' | 'consumo'
  cantidad: number
  hechoPor: 'admin' | 'gerente'
  creado: string
  anulado: boolean
  puedeAnular: boolean
}
export interface Inventario { articulos: ArticuloInventario[]; movimientos: MovimientoInventario[] }
export interface Falla {
  id: number
  herramienta: string
  medida: string | null
  otra: string | null
  descripcion: string
  hechoPor: 'admin' | 'gerente'
  creado: string
  resuelta: string | null
}
export const getInventario = () => request<Inventario & { ok: boolean }>('/inventario')
export const registrarConsumo = (x: { item: string; cantidad: number; registroId: string }) => request<{ ok: boolean }>('/inventario/consumo', 'POST', x)
export const registrarExistencia = (tipo: 'surtir' | 'contar', x: { item: string; destino: Destino; cantidad: number; registroId: string }) => request<{ ok: boolean }>(`/inventario/${tipo}`, 'POST', x)
export const ponerMinimo = (x: { item: string; destino: Destino; minimo: number }) => request<{ ok: boolean }>('/inventario/minimo', 'POST', x)
export const borrarMovimiento = (id: number) => request<{ ok: boolean }>(`/inventario/movimientos/${id}/borrar`, 'POST', {})
export const anularMovimiento = (id: number) => request<{ ok: boolean }>(`/inventario/movimientos/${id}/anular`, 'POST', {})
export const getFallas = () => request<{ ok: boolean; fallas: Falla[] }>('/fallas')
export const reportarFalla = (x: { herramienta: string; medida?: string; otra?: string; descripcion: string; registroId: string }) => request<{ ok: boolean }>('/fallas', 'POST', x)
export const resolverFalla = (id: number) => request<{ ok: boolean }>(`/fallas/${id}/resolver`, 'POST', {})
