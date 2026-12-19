export interface Service {
  id: string
  name: string
  price: number
}

export interface Product {
  id: string
  name: string
  // Sale subtotal for this ticket line.
  amount: number
  // Cost per unit when known.
  cost?: number
  // Units sold; `amount` remains the sale subtotal for backward compatibility.
  quantity?: number
}

export interface TicketItem {
  serviceId: string
  quantity: number
}

export interface Ticket {
  id: string
  date: string
  timestamp: string
  items: TicketItem[]
  // Barberos que participaron en los servicios de este ticket. Ausente en
  // tickets históricos: se interpreta como todo el roster de esa fecha.
  participatingBarbers?: BarberId[]
  appointmentId?: number
  appointmentStart?: string
  clientName?: string
  clientPhone?: string
  registeredBy?: 'admin' | 'gerente'
  registeredAt?: string
  products: Product[]
  tip: number
  total: number
  subtotal: number
  notes?: string
}

// Gasto: solo descripcion y monto. El gasto se resta de la ganancia de UMBRA.
// (category / affectedWorkers / notes se conservan como opcionales para poder
//  leer los gastos historicos que ya estan guardados en pos_state)
export interface Expense {
  id: string
  date: string
  timestamp: string
  description: string
  amount: number
  category?: string
  affectedWorkers?: ('UMBRA' | 'Sebastián' | 'David' | 'Ángel')[]
  notes?: string
}

export interface DailyRecord {
  date: string
  tickets: Ticket[]
  // Selección predeterminada para tickets nuevos del resto de este día.
  barberSelectionDefault?: BarberId[]
  expenses: Expense[]
  closingCash?: number
  discrepancy?: number
  isClosed: boolean
}

export type BarberId = 'Sebastián' | 'José' | 'David' | 'Ángel'

export interface Barber {
  id: BarberId
  name: string
  commissionRate?: number
}

export interface RetardoBarbero {
  id: number
  barberId: BarberId
  attendanceDate: string
  arrivalTime: string
  lateMinutes: number
  deductionAmount: number
  registeredBy: 'admin' | 'gerente'
  registeredAt: string
  voidedAt?: string | null
  voidedBy?: 'admin' | 'gerente' | null
  voidReason?: string | null
  editHistory?: Array<{
    editedAt: string
    editedBy: 'admin' | 'gerente'
    previous: {arrivalTime: string; lateMinutes: number; deductionAmount: number}
  }>
}

export interface BarberEarnings {
  barber: string
  grossEarnings: number
  deductions: number
  netEarnings: number
}

export interface ExpenseCategory {
  id: string
  name: string
  isCustom?: boolean
}

// ---- Tipos del panel administrativo (clientes / citas / comportamiento) ----

export interface ListaResponse<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface ClienteResumen {
  telefono: string
  nombre: string | null
  nombre_perfil_whatsapp?: string | null
  estado: string | null
  inasistencias: number | null
  citas_activas: number | null
  citas_canceladas: number | null
  total_citas: number | null
  ultima_visita: string | null
  fecha_creacion: string | null
  visitas: number
  citas_pendientes: number
}

export interface CitaAdmin {
  id: number
  cliente_telefono?: string
  inicio: string
  fin: string
  status_cita: string
  fecha_creacion: string | null
  estado_recordatorio?: string | null
  source?: string | null
  cliente_nombre?: string | null
  cliente_estado?: string | null
  visit_registered?: boolean
  visit_ticket_id?: string
  visit_registered_by?: 'admin' | 'gerente'
  visit_registered_at?: string
  visit_ticket?: Ticket | null
  historial?: Array<{ inicio: string; status_cita: string }>
}

export interface HistorialEvento {
  tipo: 'ban'
  id: number
  cliente_telefono: string
  reason_type: string
  cita_id: number | null
  motivo: string | null
  admin_user: string | null
  created_at: string
}

export interface ClienteStats {
  total: number
  finalizadas: number
  canceladas: number
  inasistencias_citas: number
  pendientes: number
}

export interface ApelacionInasistencia {
  id: number
  cita_id: string
  cita_inicio: string | null
  justificacion: string
  status: string
  created_at: string
  report_sent_at?: string | null
  report_status?: 'pending' | 'sending' | 'sent' | 'failed'
  report_started_at?: string | null
  report_error?: string | null
  reviewed_at?: string | null
  reviewed_by?: string | null
  resolution?: string | null
}

export interface ClientePerfil extends ClienteResumen {
  id_chatwoot?: number | null
  nombre_perfil_whatsapp: string | null
  fecha_actualizacion: string | null
  canal_registro: string | null
  stats: ClienteStats
  proxima_cita: CitaAdmin | null
  citas_recientes: CitaAdmin[]
  historial_eventos: HistorialEvento[]
  apelaciones_inasistencia?: ApelacionInasistencia[]
}

// ---- Chat con clientes (WhatsApp vía Chatwoot, siempre a través de la API) ----
export type ChatAuthor = 'cliente' | 'bot' | 'equipo' | 'sistema'
export type ChatAttentionReason = 'asesor' | 'problema' | 'queja' | 'apelacion' | 'aviso'

export interface ChatAttachment {
  index: number
  type: string
  fileName: string
  contentType: string
  size: number | null
  latitude?: number
  longitude?: number
}

export interface ChatMessage {
  id: number
  author: ChatAuthor
  authorName: string
  posRole: 'admin' | 'gerente' | null
  text: string
  at: string | null
  private: boolean
  failed: boolean
  attachments?: ChatAttachment[]
}

export interface ChatAttention {
  needsAttention: boolean
  reason: ChatAttentionReason | null
  label: string | null
  since: string | null
}

export interface ChatWindow {
  open: boolean
  lastIncomingAt: string | null
  closesAt: string | null
}

export interface ChatView {
  cliente: { telefono?: string; nombre: string }
  conversation: { id: number; status?: string | null } | null
  messages: ChatMessage[]
  hasMore: boolean
  window?: ChatWindow
  attention?: ChatAttention
  botPause?: { active: boolean; until: string | null }
  ventana?: { desde: string; hasta: string } | null
  servidorAhora?: string
}

export interface ChatInboxItem {
  conversationId: number
  telefono?: string
  citaId?: number
  nombre: string
  nombrePerfilWhatsapp?: string
  lastActivityAt: string | null
  lastMessage: { author: ChatAuthor; text: string } | null
  lastIncomingId: number
  lastIncomingAt: string | null
  unread: boolean
  attended: boolean
  markedAttended: boolean
  ventanaHasta?: string
  attention: ChatAttention
}

export type ChatInboxFilter = 'todas' | 'sin-leer' | 'por-atender' | 'atendidas'

export interface ChatLiveEvent {
  tipo:
    | 'message_created'
    | 'message_updated'
    | 'conversation_updated'
    | 'conversation_status_changed'
    | 'ventana_cerrada'
    | 'canal_listo'
    | 'canal_sin_webhook'
  conversationId?: number
  citaId?: number
  at: string
}

export interface ChatAttentionSummary {
  count: number
  items: Array<{
    conversationId: number
    telefonoKey: string
    reason: ChatAttentionReason
    label: string
    since: string | null
  }>
}

export interface ChatAppointmentAttention {
  citaId: number
  reason: ChatAttentionReason
  label: string
  since: string | null
  conversationId: number
  ventanaHasta?: string
}

// ---- Fallos del bot (solo administrador): casos que detecta el monitor de n8n ----
export type FalloGravedad = 'alta' | 'media' | 'baja'
export type FalloEstado = 'nuevo' | 'descartado' | 'resuelto_a_mano' | 'enviado_ia' | 'arreglado'
export type FalloIaEstado = 'en_cola' | 'trabajando' | 'pruebas_fallaron' | 'desplegado' | 'revertido' | 'error'

export interface BotFalloIa {
  estado: FalloIaEstado | null
  enCurso: boolean
  mensaje: string | null
  detalle: string | null
  actualizadoEn: string | null
  commitUrl: string | null
}

export interface BotFalloItem {
  id: string
  ocurrioEn: string | null
  clienteNombre: string
  clienteTelefono: string
  origen: string
  tipo: string
  gravedad: FalloGravedad
  resumen: string
  estado: FalloEstado
  clientePendiente: boolean
  decididoPor: string | null
  decididoEn: string | null
  nota: string | null
  desplegadoEn: string | null
  ia: BotFalloIa
  acciones: { descartar: boolean; resolver: boolean; corregir: boolean; reintento: boolean }
}

export interface BotFalloEvidencia {
  id: string
  hora: string | null
  de: 'cliente' | 'bot' | 'humano' | 'sistema'
  texto: string
}

export interface BotFalloDetalle extends BotFalloItem {
  conversacionId: string | null
  pidioCliente: string
  hizoBot: string
  causaProbable: string
  arregloPropuesto: string
  evidencia: BotFalloEvidencia[]
}

export interface BotFallosRevision {
  revisadoHasta: string | null
  ultimaCorrida: string | null
  conversaciones: number
  casosDetectados: number
  casosNuevos: number
  erroresIa: number
  detenido: boolean
  horasSinCorrer: number | null
}

export interface BotFallosResumen {
  nuevos: number
  nuevosGraves: number
  clientesPendientes: number
  enCorreccion: number
  requierenAtencion: number
  attention: boolean
  revision: BotFallosRevision
}
