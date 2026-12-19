import express from 'express'
import cors from 'cors'
import pkg from 'pg'
import crypto from 'node:crypto'
import {
  calculateDailyFinancialBreakdown,
  calculateDailyFinancialBreakdownForRange,
  calculateFinancialSummary,
  BARBER_IDS,
  calculateFinancialPeriods,
  calculateRetardo,
  calculateRetardoForDate,
  calculateTicketAmounts,
  dailyBarberPayoutsForGerente,
  getServicePrice,
} from './payroll.js'
import {
  appendTicketToDailyRecord,
  normalizeTicketParticipants,
  replaceTicketInState,
  validateTicketParticipantState,
} from './ticket-participants.js'
import {
  mergeManagerPosState,
  preserveMissingBarberMetadata,
  redactPosStateForManager,
  removeTicketsByIdFromPosState,
  stripBarberAssignmentsFromPosState,
  isPosStateResetEpochCurrent,
} from './pos-state.js'
import {
  canCorrectAttendanceForRole,
  canCorrectNoShowForRole,
  canEditRegisteredVisitForRole,
  isAttendanceCorrectionOpen,
  isNoShowDue,
  isSameMexicoDay,
} from './attendance-window.js'
import {
  calculateAttendanceCorrectionCounts,
  planAttendanceCorrection,
  validateAttendanceCorrectionReason,
} from './attendance-correction.js'
import {
  canCancelAppointmentForRole,
  canUndoRegisteredRecord,
  canViewFinancialSummary,
  createRequirePin,
  permissionsForRole,
  roleForPin,
} from './auth.js'
import { readPinsFromEnv } from './env-pins.js'
import { createChatwootClient } from './chatwoot-client.js'
import { CHAT_SCHEMA_SQL, createChatService, parseAllowlist } from './chat-service.js'
import { createChatAudioConverter } from './chat-audio.js'
import { registerChatRoutes } from './chat-routes.js'
import { AI_SCHEMA_SQL, createAiAssistant } from './ai-assistant.js'
import { registerAiRoutes } from './ai-routes.js'
import { createChatEventBroker } from './chat-events.js'
import { createChatwootWebhookHandler } from './chat-webhook.js'
import { BOT_FALLOS_SCHEMA_SQL, createBotFallosService } from './bot-fallos-service.js'
import { registerBotFallosRoutes } from './bot-fallos-routes.js'
import {
  calculateNoShowCorrectionCounts,
  manualNoShowBanTransition,
  manualNoShowBanNotificationPayload,
  NO_SHOWS_TO_BLOCK,
  shouldAutoBanForNoShows,
  shouldReverseAutomaticBan,
  validateManualNoShowCount,
  validateManualNoShowReason,
} from './no-show-correction.js'
import {
  matchesNoShowAppealSource,
  normalizeNoShowAppealInput,
  normalizeNoShowAppealStartInput,
  selectUniqueNoShowAppealSource,
} from './no-show-appeal.js'
import {
  canQueryAppointmentDate,
  buildCalendarCancellationRequest,
  canCancelAppointment,
  noShowTemplateVariables,
  noShowAppealWindow,
  pendingNoShowMessages,
  shouldProcessNoShowCandidate,
} from './appointment-lifecycle.js'
import { isVisitDeletionAllowedForRole, planVisitDeletion } from './visit-deletion.js'
import { AUDIT_SCHEMA_SQL, writeAuditEvent } from './audit.js'
import { createAdminRouteGuard, createManagerHoursGuard, managerLoginResponse } from './gerente-access.js'
import { sanitizeManagerRequest, sanitizeManagerResponse } from './sanitize-output.js'
import { agendaRange, checkAccessHours, isManagerAppointmentVisible, looksLikePhoneQuery, normalizeNameSearch } from './gerente-policy.js'
import {
  createStripePaymentService,
  StripePaymentInputError,
  StripePaymentsDisabledError,
  StripeWebhookSignatureError,
} from './stripe-payment-preparation.js'

const { Pool } = pkg

const PORT = process.env.PORT || 3000
const GERENTE_HORA_ABRE = process.env.GERENTE_HORA_ABRE || '09:00'
const GERENTE_HORA_CIERRA = process.env.GERENTE_HORA_CIERRA || '19:00'
const GERENTE_CHAT_MINUTOS = Number.isFinite(Number(process.env.GERENTE_CHAT_MINUTOS))
  && Number(process.env.GERENTE_CHAT_MINUTOS) >= 0
  ? Number(process.env.GERENTE_CHAT_MINUTOS)
  : 60

// Variables separadas (no DATABASE_URL) para evitar problemas con caracteres
// especiales en la contraseña (#, &, !, *, etc.)
const { PGHOST, PGUSER, PGPASSWORD, PGDATABASE } = process.env
const PGPORT = parseInt(process.env.PGPORT || '5432', 10)

// Base de datos de clientes/citas (separada de pos_umbra)
const CLIENTES_DATABASE = process.env.CLIENTES_DATABASE || 'clientes'

// PIN de administrador para los endpoints del panel (token simple) y PIN del
// gerente (mismo panel, pero sin nada relacionado con gastos). Solo se leen del
// entorno: el código no trae valores por defecto y, si falta alguno, el
// servidor no arranca.
const { adminPin: ADMIN_PIN, gerentePin: GERENTE_PIN } = readPinsFromEnv(process.env)

// URL base de n8n para notificaciones WhatsApp
const N8N_BASE_URL = process.env.N8N_BASE_URL || 'https://n8n.umbrabarbershop.com'
const N8N_NOTIFY_PATH = process.env.N8N_NOTIFY_PATH || '/webhook/umbra-notificar'
const NOTIFY_TOKEN = process.env.NOTIFY_TOKEN || ''

// URL interna de n8n (red docker compartida con pos-api) para operaciones
// que requieren credenciales de Google Calendar (borrado de eventos).
const N8N_INTERNAL_URL = process.env.N8N_INTERNAL_URL || 'http://n8n:5678'

const N8N_CANCEL_PATH = process.env.N8N_CANCEL_PATH_EXACT || '/webhook/pos-cancelar-cita-exact'
const N8N_NO_SHOW_NOTIFY_PATH = process.env.N8N_NO_SHOW_NOTIFY_PATH || '/webhook/pos-notificar-inasistencia'
const N8N_INASISTENCIA_COLOR_PATH = process.env.N8N_INASISTENCIA_COLOR_PATH || '/webhook/pos-inasistencia-rojo'

const N8N_WAITLIST_PATH = process.env.N8N_WAITLIST_PATH || '/webhook/pos-procesar-waitlist'

// Chat con clientes (Chatwoot). El token SOLO se lee del entorno; si falta, el
// chat responde "no configurado" y el resto del POS sigue funcionando.
const CHATWOOT_BASE_URL = process.env.CHATWOOT_BASE_URL || 'http://chatwoot:3000'
const CHATWOOT_ACCOUNT_ID = process.env.CHATWOOT_ACCOUNT_ID || '1'
const CHATWOOT_INBOX_ID = process.env.CHATWOOT_INBOX_ID || ''
const CHAT_BOT_PAUSE_MINUTES = Number(process.env.CHAT_BOT_PAUSE_MINUTES || 15)
if (!PGHOST || !PGUSER || !PGPASSWORD || !PGDATABASE) {
  console.error('FATAL: faltan variables de entorno PGHOST/PGUSER/PGPASSWORD/PGDATABASE')
  process.exit(1)
}

// Pool principal: POS (pos_umbra)
const pool = new Pool({
  host: PGHOST,
  port: PGPORT,
  user: PGUSER,
  password: PGPASSWORD,
  database: PGDATABASE,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
})

// Pool secundario: clientes/citas (mismo usuario, distinta base)
const clientesPool = new Pool({
  host: PGHOST,
  port: PGPORT,
  user: PGUSER,
  password: PGPASSWORD,
  database: CLIENTES_DATABASE,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
})

// Crea la tabla si no existe (POS). Reintenta porque Postgres puede tardar.
async function initDb(retries = 10) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS pos_state (
          id INTEGER PRIMARY KEY DEFAULT 1,
          data JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          reset_epoch BIGINT NOT NULL DEFAULT 0,
          CONSTRAINT pos_state_singleton CHECK (id = 1)
        );
        ALTER TABLE pos_state ADD COLUMN IF NOT EXISTS reset_epoch BIGINT NOT NULL DEFAULT 0;
      `)
      await pool.query(`
        INSERT INTO pos_state (id, data)
        VALUES (1, '{}'::jsonb)
        ON CONFLICT (id) DO NOTHING;
      `)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS pos_reset_audit (
          id BIGSERIAL PRIMARY KEY,
          reset_by TEXT NOT NULL,
          tickets_voided INTEGER NOT NULL,
          expenses_removed INTEGER NOT NULL,
          visits_voided INTEGER NOT NULL,
          retardos_voided INTEGER NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS retardos_barberos (
          id BIGSERIAL PRIMARY KEY,
          barber_id TEXT NOT NULL,
          attendance_date DATE NOT NULL,
          arrival_time TIME NOT NULL,
          late_minutes INTEGER NOT NULL CHECK (late_minutes >= 0),
          deduction_amount NUMERIC(10,2) NOT NULL CHECK (deduction_amount >= 0),
          registered_by TEXT NOT NULL CHECK (registered_by IN ('admin','gerente')),
          registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          voided_at TIMESTAMPTZ,
          voided_by TEXT CHECK (voided_by IN ('admin','gerente')),
          void_reason TEXT,
          edit_history JSONB NOT NULL DEFAULT '[]'::jsonb
        );
      `)
      await pool.query(`
        ALTER TABLE retardos_barberos
          ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS voided_by TEXT,
          ADD COLUMN IF NOT EXISTS void_reason TEXT,
          ADD COLUMN IF NOT EXISTS edit_history JSONB NOT NULL DEFAULT '[]'::jsonb;
        ALTER TABLE retardos_barberos
          DROP CONSTRAINT IF EXISTS retardos_barberos_barber_id_attendance_date_key;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_retardos_activos_barbero_fecha
          ON retardos_barberos (barber_id, attendance_date) WHERE voided_at IS NULL;
      `)
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_retardos_barbero_fecha
        ON retardos_barberos (barber_id, attendance_date DESC);
      `)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS pos_visits (
          id BIGSERIAL PRIMARY KEY,
          ticket_id TEXT NOT NULL UNIQUE,
          appointment_id BIGINT,
          visit_date DATE NOT NULL,
          client_phone TEXT,
          client_name TEXT,
          ticket_data JSONB NOT NULL,
          registered_by TEXT NOT NULL CHECK (registered_by IN ('admin','gerente')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          voided_at TIMESTAMPTZ,
          voided_by TEXT CHECK (voided_by IN ('admin','gerente')),
          void_reason TEXT
        );
      `)
      await pool.query(`
        ALTER TABLE pos_visits
          ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS voided_by TEXT,
          ADD COLUMN IF NOT EXISTS void_reason TEXT;
        ALTER TABLE pos_visits
          DROP CONSTRAINT IF EXISTS pos_visits_appointment_id_key;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_visits_appointment_activa
          ON pos_visits (appointment_id) WHERE appointment_id IS NOT NULL AND voided_at IS NULL;
      `)
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_pos_visits_date
        ON pos_visits (visit_date DESC, created_at DESC);
      `)
      const stateResult = await pool.query('SELECT data FROM pos_state WHERE id=1')
      const currentState = stateResult.rows[0]?.data ?? {}
      const unassignedState = stripBarberAssignmentsFromPosState(currentState)
      if (JSON.stringify(currentState) !== JSON.stringify(unassignedState)) {
        await pool.query('UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1',
          [JSON.stringify(unassignedState)])
      }
      await pool.query(`
        UPDATE pos_visits
        SET ticket_data=ticket_data-'barberId'-'barberAssignmentHidden'
        WHERE ticket_data ? 'barberId' OR ticket_data ? 'barberAssignmentHidden'
      `)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS auto_inasistencia_config (
          id SMALLINT PRIMARY KEY CHECK (id=1),
          enabled_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        INSERT INTO auto_inasistencia_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
        CREATE TABLE IF NOT EXISTS auto_inasistencia_notificaciones (
          cita_id BIGINT PRIMARY KEY,
          telefono TEXT NOT NULL,
          inicio TIMESTAMPTZ NOT NULL,
          fin TIMESTAMPTZ,
          motivo TEXT NOT NULL,
          strikes INTEGER NOT NULL DEFAULT 0,
          amonestaciones INTEGER NOT NULL DEFAULT 0,
          ban_required BOOLEAN NOT NULL DEFAULT FALSE,
          provider_message_id TEXT,
          strike_sent_at TIMESTAMPTZ,
          ban_sent_at TIMESTAMPTZ,
          attempt_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `)
      await pool.query(`
        ALTER TABLE auto_inasistencia_notificaciones
          ADD COLUMN IF NOT EXISTS inicio TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS fin TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS cancelled_by TEXT,
          ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
          ADD COLUMN IF NOT EXISTS inasistencias INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS provider_message_id TEXT,
          ADD COLUMN IF NOT EXISTS strike_sent_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS inasistencia_sent_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS amonestaciones INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS correction_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS correction_by TEXT,
          ADD COLUMN IF NOT EXISTS correction_ticket_id TEXT,
          ADD COLUMN IF NOT EXISTS apology_status TEXT NOT NULL DEFAULT 'not_required',
          ADD COLUMN IF NOT EXISTS apology_sent_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS apology_last_error TEXT,
          ADD COLUMN IF NOT EXISTS no_show_policy_version SMALLINT NOT NULL DEFAULT 1,
          ADD COLUMN IF NOT EXISTS inasistencia_delivery_status TEXT NOT NULL DEFAULT 'pending',
          ADD COLUMN IF NOT EXISTS ban_delivery_status TEXT NOT NULL DEFAULT 'pending';
        ALTER TABLE auto_inasistencia_notificaciones ALTER COLUMN strikes SET DEFAULT 0;
        UPDATE auto_inasistencia_notificaciones
        SET inasistencia_sent_at=COALESCE(inasistencia_sent_at,strike_sent_at)
        WHERE strike_sent_at IS NOT NULL AND inasistencia_sent_at IS NULL;
        UPDATE auto_inasistencia_notificaciones
        SET inasistencia_delivery_status='sent'
        WHERE inasistencia_sent_at IS NOT NULL AND inasistencia_delivery_status<>'sent';
        UPDATE auto_inasistencia_notificaciones
        SET ban_delivery_status='sent'
        WHERE ban_sent_at IS NOT NULL AND ban_delivery_status<>'sent';
        UPDATE auto_inasistencia_notificaciones
        SET inasistencia_delivery_status='unknown'
        WHERE inasistencia_delivery_status='sending' AND inasistencia_sent_at IS NULL;
        UPDATE auto_inasistencia_notificaciones
        SET ban_delivery_status='unknown'
        WHERE ban_delivery_status='sending' AND ban_sent_at IS NULL;
        CREATE INDEX IF NOT EXISTS auto_inasistencia_apology_pending_idx
          ON auto_inasistencia_notificaciones (correction_at)
          WHERE apology_status='pending_template';
      `)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS no_show_appeals (
          id BIGSERIAL PRIMARY KEY,
          cita_id BIGINT NOT NULL,
          cita_inicio TIMESTAMPTZ,
          cliente_telefono TEXT NOT NULL,
          provider_message_id TEXT NOT NULL UNIQUE,
          justificacion TEXT NOT NULL CHECK (char_length(btrim(justificacion)) >= 10),
          status TEXT NOT NULL DEFAULT 'pendiente_revision'
            CHECK (status IN ('pendiente_revision','en_revision','resuelta','rechazada')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          report_sent_at TIMESTAMPTZ,
          report_status TEXT NOT NULL DEFAULT 'pending',
          report_started_at TIMESTAMPTZ,
          report_error TEXT,
          reviewed_at TIMESTAMPTZ,
          reviewed_by TEXT,
          resolution TEXT
        );
        CREATE INDEX IF NOT EXISTS no_show_appeals_cliente_created_idx
          ON no_show_appeals (cliente_telefono, created_at DESC);
        ALTER TABLE no_show_appeals ADD COLUMN IF NOT EXISTS cita_inicio TIMESTAMPTZ;
        ALTER TABLE no_show_appeals ADD COLUMN IF NOT EXISTS report_sent_at TIMESTAMPTZ;
        ALTER TABLE no_show_appeals ADD COLUMN IF NOT EXISTS report_status TEXT NOT NULL DEFAULT 'pending';
        ALTER TABLE no_show_appeals ADD COLUMN IF NOT EXISTS report_started_at TIMESTAMPTZ;
        ALTER TABLE no_show_appeals ADD COLUMN IF NOT EXISTS report_error TEXT;
        UPDATE no_show_appeals SET report_status='sent'
          WHERE report_sent_at IS NOT NULL AND report_status<>'sent';
        CREATE TABLE IF NOT EXISTS no_show_appeal_initiations (
          provider_message_id TEXT PRIMARY KEY,
          cita_id BIGINT NOT NULL,
          cliente_telefono TEXT NOT NULL,
          cita_inicio TIMESTAMPTZ NOT NULL,
          initiated_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS no_show_appeal_initiations_cliente_created_idx
          ON no_show_appeal_initiations (cliente_telefono, initiated_at DESC);
      `)
      await pool.query(CHAT_SCHEMA_SQL)
      await pool.query(AUDIT_SCHEMA_SQL)
      await pool.query(AI_SCHEMA_SQL)
      await pool.query(BOT_FALLOS_SCHEMA_SQL)
      console.log('DB lista ✓')
      return
    } catch (err) {
      console.error(`Intento ${attempt}/${retries} fallido al conectar con Postgres:`, err.message)
      if (attempt === retries) throw err
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
}

const app = express()
app.use(cors())
const stripePaymentService = createStripePaymentService({ clientesPool })

// Stripe requiere el cuerpo original para verificar el HMAC. Este endpoint se
// registra antes de express.json para no alterar los bytes firmados.
app.post('/webhooks/stripe', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: 'Se requiere application/json sin modificar.' })
    }
    const result = await stripePaymentService.handleWebhook(req.body, req.get('stripe-signature'))
    return res.json(result)
  } catch (error) {
    if (error instanceof StripePaymentsDisabledError) {
      return res.status(503).json({ error: 'Los pagos aún no están configurados.' })
    }
    if (error instanceof StripeWebhookSignatureError) {
      return res.status(400).json({ error: 'Firma Stripe inválida.' })
    }
    if (error instanceof StripePaymentInputError) {
      return res.status(error.status || 400).json({ error: error.message })
    }
    console.error('POST /webhooks/stripe error:', error.message)
    return res.status(500).json({ error: 'No se pudo procesar el evento Stripe.' })
  }
})
// Conserva los bytes originales para verificar la firma HMAC del webhook de Chatwoot.
app.use('/webhooks/chatwoot', express.raw({ type: 'application/json', limit: '1mb' }))
app.use(express.json({ limit: '10mb' }))

app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

// Middleware de autenticación administrativa (PIN como token).
// Hay dos roles: admin (dueños, acceso total) y gerente (todo menos gastos).
const requireAdmin = createRequirePin(() => ({ adminPin: ADMIN_PIN, gerentePin: GERENTE_PIN }))
const writeManagerAudit = (event) => writeAuditEvent(pool, event)
const managerHoursGuard = createManagerHoursGuard({
  openAt: GERENTE_HORA_ABRE,
  closeAt: GERENTE_HORA_CIERRA,
  writeAudit: writeManagerAudit,
})
const adminRouteGuard = createAdminRouteGuard()

function matchesInternalToken(provided, expected) {
  if (!provided || !expected) return false
  const providedBytes = Buffer.from(String(provided))
  const expectedBytes = Buffer.from(String(expected))
  return providedBytes.length === expectedBytes.length
    && crypto.timingSafeEqual(providedBytes, expectedBytes)
}

app.post('/internal/stripe/payment-links', async (req, res) => {
  if (!matchesInternalToken(req.get('x-umbra-payment-token'), process.env.STRIPE_PAYMENT_API_TOKEN)) {
    return res.status(401).json({ error: 'No autorizado.' })
  }
  try {
    const result = await stripePaymentService.createPaymentLink(
      req.body || {},
      req.get('idempotency-key'),
    )
    return res.status(201).json(result)
  } catch (error) {
    if (error instanceof StripePaymentsDisabledError) {
      return res.status(503).json({ error: 'Los pagos aún no están configurados.' })
    }
    if (error instanceof StripePaymentInputError) {
      return res.status(error.status || 400).json({ error: error.message })
    }
    console.error('POST /internal/stripe/payment-links error:', error.message)
    return res.status(502).json({ error: 'No se pudo crear el enlace de pago.' })
  }
})

// ---- Helpers de normalización ----

// Normaliza un teléfono a solo dígitos (tolera +52, espacios, guiones, paréntesis)
const normalizePhone = (raw) => String(raw || '').replace(/\D/g, '')

function dateKeyMexico(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value))
  const get = (type) => parts.find((part) => part.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function validateExpenseState(state) {
  for (const [date, record] of Object.entries(state || {})) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return `El registro de ${date} no tiene un formato válido.`
    }
    if (record.expenses !== undefined && record.expenses !== null && !Array.isArray(record.expenses)) {
      return `Los gastos de ${date} no tienen un formato válido.`
    }
    const expenseIds = new Set()
    for (const expense of Array.isArray(record.expenses) ? record.expenses : []) {
      const id = String(expense?.id || '').trim()
      const amount = Number(expense?.amount)
      if (!id || expenseIds.has(id)) return `Hay un ID de gasto vacío o repetido en ${date}.`
      if (!Number.isFinite(amount) || amount < 0) return `El monto de un gasto de ${date} no es válido.`
      if (expense.date && expense.date !== date) return `La fecha de un gasto no coincide con ${date}.`
      if (expense.affectedWorkers !== undefined && expense.affectedWorkers !== null
          && !Array.isArray(expense.affectedWorkers)) return `La asignación de un gasto de ${date} no es válida.`
      const workers = Array.isArray(expense.affectedWorkers) ? expense.affectedWorkers : []
      if (workers.some((worker) => ![...BARBER_IDS, 'UMBRA'].includes(worker))
          || new Set(workers).size !== workers.length) {
        return `La asignación de un gasto de ${date} contiene una entidad inválida o repetida.`
      }
      expenseIds.add(id)
    }
  }
  return null
}

function normalizeClosingTotals(state) {
  for (const [date, record] of Object.entries(state || {})) {
    if (record.closingCash === undefined || record.closingCash === null) continue
    const closingCash = Number(record.closingCash)
    if (!Number.isFinite(closingCash) || closingCash < 0) return `El total contado de ${date} no es válido.`
    const totalSales = (Array.isArray(record.tickets) ? record.tickets : []).reduce((sum, ticket) => {
      const amounts = calculateTicketAmounts(
        Array.isArray(ticket?.items) ? ticket.items : [],
        Array.isArray(ticket?.products) ? ticket.products : [],
        Number(ticket?.tip || 0), date,
      )
      return sum + amounts.total
    }, 0)
    const roundedCash = Math.round((closingCash + Number.EPSILON) * 100) / 100
    record.closingCash = roundedCash
    record.discrepancy = Math.round((roundedCash - totalSales + Number.EPSILON) * 100) / 100
  }
  return null
}

async function addVisitRegistrationMetadata(state) {
  const result = await pool.query(
    `SELECT ticket_id, appointment_id::text AS appointment_id, registered_by, created_at
     FROM pos_visits WHERE voided_at IS NULL`
  )
  const visits = new Map(result.rows.map((row) => [String(row.ticket_id), row]))
  const appointmentIds = [...new Set(result.rows.map((row) => row.appointment_id).filter(Boolean))]
  const starts = appointmentIds.length
    ? await clientesPool.query(`SELECT id::text AS id, inicio FROM citas WHERE id=ANY($1::bigint[])`, [appointmentIds])
    : { rows: [] }
  const appointmentStarts = new Map(starts.rows.map((row) => [row.id, new Date(row.inicio).toISOString()]))
  const cleaned = stripBarberAssignmentsFromPosState(state)
  return Object.fromEntries(Object.entries(cleaned).map(([date, record]) => [date, {
    ...record,
    tickets: (Array.isArray(record?.tickets) ? record.tickets : []).map((ticket) => {
      const visibleTicket = { ...ticket }
      delete visibleTicket.registeredBy
      delete visibleTicket.registeredAt
      const visit = visits.get(String(ticket.id))
      return visit ? {
        ...visibleTicket,
        registeredBy: visit.registered_by,
        registeredAt: new Date(visit.created_at).toISOString(),
        ...(visit.appointment_id && appointmentStarts.has(visit.appointment_id)
          ? { appointmentStart: appointmentStarts.get(visit.appointment_id) } : {}),
      } : visibleTicket
    }),
  }]))
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function visitTicketSignature(ticket) {
  const value = { ...ticket }
  for (const key of ['registeredBy', 'registeredAt', 'barberId', 'barberAssignmentHidden']) delete value[key]
  return stableJson(value)
}

function findTicketInState(state, ticketId) {
  for (const record of Object.values(state || {})) {
    const ticket = (Array.isArray(record?.tickets) ? record.tickets : [])
      .find((item) => String(item.id) === String(ticketId))
    if (ticket) return ticket
  }
  return null
}

async function validateVisitCorrections(state, role) {
  const visits = await pool.query(
    `SELECT ticket_id, appointment_id::text AS appointment_id, registered_by, ticket_data
     FROM pos_visits WHERE voided_at IS NULL`
  )
  if (!visits.rows.length) return ''
  const appointmentIds = [...new Set(visits.rows.map((row) => row.appointment_id).filter(Boolean))]
  const statuses = new Map()
  if (appointmentIds.length) {
    const appointments = await clientesPool.query(
      `SELECT id::text AS id, status_cita FROM citas WHERE id = ANY($1::bigint[])`, [appointmentIds]
    )
    appointments.rows.forEach((row) => statuses.set(row.id, row.status_cita))
  }
  for (const visit of visits.rows) {
    const current = visit.ticket_data || {}
    const incoming = findTicketInState(state, visit.ticket_id)
    if (!incoming) return 'Deshaz la visita desde Historial para conservar el registro de auditoría.'
    if (visitTicketSignature(current) === visitTicketSignature(incoming)) continue
    if (visit.appointment_id && !['pendiente', 'finalizada'].includes(statuses.get(visit.appointment_id))) {
      return 'La cita ya no admite correcciones.'
    }
    if (!canEditRegisteredVisitForRole(
      role,
      visit.registered_by,
      Boolean(visit.appointment_id || incoming.appointmentId),
    )) {
      return 'Solo puedes corregir visitas que registraste tú.'
    }
  }
  return ''
}

async function correctNoShowAppointmentInTransaction(client, cita, role, ticketId, correctionReason) {
  const userResult = await client.query(
    `SELECT inasistencias, total_citas, ultima_visita, estado
     FROM usuarios_chatbot WHERE telefono=$1 FOR UPDATE`,
    [cita.cliente_telefono]
  )
  const user = userResult.rows[0]
  if (!user) throw new Error('No se encontró el cliente asociado a la cita.')

  const correctedCounts = calculateNoShowCorrectionCounts({
    inasistencias: user.inasistencias,
    totalCitas: user.total_citas,
  })
  const reason = String(correctionReason || `Inasistencia corregida al registrar el ticket ${ticketId}.`).trim()

  await client.query(
    `UPDATE citas SET status_cita='finalizada', estado_recordatorio='inasistencia_color_clear_pending' WHERE id=$1`,
    [cita.id]
  )
  await client.query(
    `UPDATE usuarios_chatbot
     SET inasistencias=$2, total_citas=$3,
         ultima_visita=GREATEST(COALESCE(ultima_visita, $4::timestamptz), $4::timestamptz)
     WHERE telefono=$1`,
    [cita.cliente_telefono, correctedCounts.inasistencias, correctedCounts.totalCitas, cita.inicio]
  )

  let automaticBanReversed = false
  if (user.estado === 'baneado') {
    const lastBan = await client.query(
      `SELECT accion, admin_user FROM ban_historial
       WHERE cliente_telefono=$1
       ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
      [cita.cliente_telefono]
    )
    if (shouldReverseAutomaticBan({
      wasBanned: true,
      inasistencias: correctedCounts.inasistencias,
      lastAction: lastBan.rows[0]?.accion,
      lastAdminUser: lastBan.rows[0]?.admin_user,
    })) {
      await client.query(`UPDATE usuarios_chatbot SET estado='activo' WHERE telefono=$1`, [cita.cliente_telefono])
      await client.query(
        `INSERT INTO ban_historial (cliente_telefono, accion, motivo, admin_user)
         VALUES ($1, 'unban', $2, $3)`,
        [cita.cliente_telefono, reason, role]
      )
      automaticBanReversed = true
    }
  }

  await client.query(
    `INSERT INTO admin_audit (admin_user, accion, cliente_telefono, cita_id, detalle)
     VALUES ($1, 'corregir_inasistencia', $2, $3, $4::jsonb)`,
    [role, cita.cliente_telefono, cita.id, JSON.stringify({
      ticketId,
      reason,
      inasistencias: correctedCounts.inasistencias,
      automaticBanReversed,
    })]
  )

  return {automaticBanReversed}
}

// Formatea fecha ISO en hora de México para mensajes legibles
function formatDateMexico(iso, withTime = true) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const opts = { timeZone: 'America/Mexico_City', day: 'numeric', month: 'long', year: 'numeric' }
    if (withTime) opts.hour = 'numeric', opts.minute = '2-digit'
    return d.toLocaleDateString('es-MX', opts)
  } catch {
    return String(iso)
  }
}

// Dispara una notificación WhatsApp vía n8n (fire-and-forget; no bloquea la respuesta).
// Normaliza un teléfono al formato de WhatsApp (52 + 10 dígitos) sin signos.
function waPhone(phone) {
  let d = String(phone || '').replace(/\D/g, '')
  if (d.length === 10) d = '52' + d
  return d
}

async function fetchWebhookWithTimeout(url, options) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30000)
  try {
    return await fetch(url, {...options, signal: controller.signal})
  } finally {
    clearTimeout(timeout)
  }
}

class NoShowDeliveryError extends Error {
  constructor(message, deliveryUnknown = false) {
    super(message)
    this.name = 'NoShowDeliveryError'
    this.deliveryUnknown = deliveryUnknown
  }
}

function webhookPayloadObject(body) {
  const value = Array.isArray(body) ? body[0] : body
  return value?.json && typeof value.json === 'object' ? value.json : value
}

function confirmedWebhookAcceptance(body) {
  const result = webhookPayloadObject(body)
  return result?.ok === true
    && result?.providerStatus === 'accepted'
    && Boolean(String(result?.providerMessageId || '').trim())
}

function providerDefinitelyRejected(body) {
  const result = webhookPayloadObject(body)
  return ['rejected', 'not_sent', 'failed_before_send'].includes(
    String(result?.providerStatus || '').toLowerCase()
  )
}

async function sendNotifyNow(payload, {requireProviderAcceptance = false} = {}) {
  const p = { ...payload }
  if (p.telefono) p.telefono = waPhone(p.telefono)
  let response
  try {
    response = await fetchWebhookWithTimeout(`${N8N_BASE_URL}${N8N_NOTIFY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-notify-token': NOTIFY_TOKEN },
      body: JSON.stringify(p),
    })
  } catch (error) {
    throw new NoShowDeliveryError(`No se confirmó el webhook de notificación: ${error.message}`, true)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new NoShowDeliveryError(
      `Webhook de notificación respondió ${response.status}`,
      !providerDefinitelyRejected(body)
    )
  }
  if (requireProviderAcceptance && !confirmedWebhookAcceptance(body)) {
    throw new NoShowDeliveryError(
      'El workflow de bloqueo no confirmó la aceptación de WhatsApp.',
      !providerDefinitelyRejected(body)
    )
  }
  return body
}

function sendNotify(payload) {
  void sendNotifyNow(payload).catch((error) => console.error('Error al notificar a n8n:', error.message))
}

async function customerTemplateData(phone) {
  const result = await clientesPool.query(
    `SELECT nombre, COALESCE(inasistencias,0)::integer AS inasistencias
     FROM usuarios_chatbot WHERE telefono=$1 LIMIT 1`, [phone]
  )
  if (!result.rows.length) throw new Error('No se encontró al cliente para preparar la plantilla.')
  return {
    nombre: String(result.rows[0].nombre || '').trim() || 'Cliente',
    inasistencias: Number(result.rows[0].inasistencias),
  }
}

async function sendNoShowNoticeNow(notification) {
  const customer = await customerTemplateData(notification.telefono)
  const templateValues = noShowTemplateVariables({
    customerName: customer.nombre,
    appointmentStart: notification.inicio,
    inasistencias: customer.inasistencias,
  })
  let response
  try {
    response = await fetchWebhookWithTimeout(`${N8N_INTERNAL_URL}${N8N_NO_SHOW_NOTIFY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-notify-token': NOTIFY_TOKEN },
      body: JSON.stringify({
        telefono: waPhone(notification.telefono),
        ...templateValues,
      }),
    })
  } catch (error) {
    throw new NoShowDeliveryError(`No se confirmó el webhook de inasistencia: ${error.message}`, true)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !confirmedWebhookAcceptance(body)) {
    throw new NoShowDeliveryError(
      `Webhook de inasistencia respondió ${response.status}: ${String(body.error || body.providerStatus || 'sin confirmación').slice(0, 200)}`,
      !providerDefinitelyRejected(body)
    )
  }
  return {
    providerMessageId: String(webhookPayloadObject(body).providerMessageId).trim(),
    inasistencias: customer.inasistencias,
  }
}

async function sendAutomaticBanNow(notification) {
  const customer = await customerTemplateData(notification.telefono)
  const templateValues = noShowTemplateVariables({
    customerName: customer.nombre,
    appointmentStart: notification.inicio,
    inasistencias: customer.inasistencias,
  })
  await sendNotifyNow({
    tipo: 'ban',
    telefono: notification.telefono,
    ...templateValues,
  }, {requireProviderAcceptance: true})
}

async function colorNoShowEventNow(appointmentId, googleEventId) {
  const response = await fetchWebhookWithTimeout(`${N8N_INTERNAL_URL}${N8N_INASISTENCIA_COLOR_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-notify-token': NOTIFY_TOKEN },
    body: JSON.stringify({ CitaId: String(appointmentId), GoogleEventId: googleEventId }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.ok !== true || body.colored !== true || String(body.colorId) !== '11') {
    throw new Error(`Webhook de color respondió ${response.status}: ${String(body.error || body.motivo || 'sin confirmación').slice(0, 200)}`)
  }
}

async function clearNoShowEventColorNow(appointmentId, googleEventId) {
  const response = await fetchWebhookWithTimeout(`${N8N_INTERNAL_URL}${N8N_INASISTENCIA_COLOR_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-notify-token': NOTIFY_TOKEN },
    body: JSON.stringify({
      CitaId: String(appointmentId),
      GoogleEventId: googleEventId,
      action: 'clear',
    }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.ok !== true || body.cleared !== true) {
    throw new Error(`Webhook para quitar color respondió ${response.status}: ${String(body.error || body.motivo || 'sin confirmación').slice(0, 200)}`)
  }
}

let noShowNotificationFlushRunning = false
async function flushNoShowNotificationQueue() {
  if (noShowNotificationFlushRunning) return
  noShowNotificationFlushRunning = true
  let queueLockClient = null
  let advisoryLockHeld = false
  try {
    queueLockClient = await pool.connect()
    const result = await pool.query(
      `SELECT cita_id::text AS cita_id, telefono, inicio, fin, motivo, inasistencias,
              ban_required, inasistencia_sent_at, ban_sent_at, cancelled_at,
              inasistencia_delivery_status, ban_delivery_status
       FROM auto_inasistencia_notificaciones
       WHERE no_show_policy_version=2 AND cancelled_at IS NULL
         AND (inasistencia_sent_at IS NULL OR (ban_required=TRUE AND ban_sent_at IS NULL))
       ORDER BY created_at
       LIMIT 25`
    )
    for (const notification of result.rows) {
      const kinds = pendingNoShowMessages({
        inasistenciaSentAt: notification.inasistencia_sent_at,
        banRequired: notification.ban_required,
        banSentAt: notification.ban_sent_at,
        cancelledAt: notification.cancelled_at,
        inasistenciaDeliveryStatus: notification.inasistencia_delivery_status,
        banDeliveryStatus: notification.ban_delivery_status,
      })
      for (const kind of kinds) {
        const lockResult = await queueLockClient.query(
          'SELECT pg_try_advisory_lock(720124, 2) AS acquired'
        )
        if (!lockResult.rows[0]?.acquired) return
        advisoryLockHeld = true
        let claimedDeliveryColumn = ''
        let providerAccepted = false
        try {
          const confirmed = await clientesPool.query(
            `SELECT 1 FROM citas c
             WHERE c.id=$1 AND c.status_cita='inasistencia' LIMIT 1`,
            [notification.cita_id]
          )
          if (!confirmed.rows.length) {
            await pool.query(
              `UPDATE auto_inasistencia_notificaciones
               SET cancelled_at=COALESCE(cancelled_at,now()),
                   cancellation_reason=COALESCE(cancellation_reason,'La cita ya no conserva una inasistencia activa.')
               WHERE cita_id=$1 AND cancelled_at IS NULL`,
              [notification.cita_id]
            )
            break
          }
          const latestResult = await pool.query(
            `SELECT inasistencia_sent_at, ban_required, ban_sent_at, cancelled_at,
                    inasistencia_delivery_status, ban_delivery_status
             FROM auto_inasistencia_notificaciones WHERE cita_id=$1`,
            [notification.cita_id]
          )
          const latest = latestResult.rows[0]
          if (!latest || !pendingNoShowMessages({
            inasistenciaSentAt: latest.inasistencia_sent_at,
            banRequired: latest.ban_required,
            banSentAt: latest.ban_sent_at,
            cancelledAt: latest.cancelled_at,
            inasistenciaDeliveryStatus: latest.inasistencia_delivery_status,
            banDeliveryStatus: latest.ban_delivery_status,
          }).includes(kind)) continue
          const deliveryColumn = kind === 'inasistencia'
            ? 'inasistencia_delivery_status'
            : 'ban_delivery_status'
          const sentColumn = kind === 'inasistencia' ? 'inasistencia_sent_at' : 'ban_sent_at'
          const claim = await pool.query(
            `UPDATE auto_inasistencia_notificaciones
             SET ${deliveryColumn}='sending', attempt_count=attempt_count+1, last_error=NULL
             WHERE cita_id=$1 AND cancelled_at IS NULL
               AND ${sentColumn} IS NULL AND ${deliveryColumn}='pending'
             RETURNING cita_id`,
            [notification.cita_id]
          )
          if (!claim.rows.length) break
          claimedDeliveryColumn = deliveryColumn
          if (kind === 'inasistencia') {
            const delivery = await sendNoShowNoticeNow(notification)
            providerAccepted = true
            await pool.query(
              `UPDATE auto_inasistencia_notificaciones
               SET inasistencia_sent_at=COALESCE(inasistencia_sent_at,now()),
                   provider_message_id=$2, inasistencias=$3,
                   inasistencia_delivery_status='sent',
                   apology_status=CASE
                     WHEN correction_at IS NOT NULL AND cancelled_at IS NOT NULL
                       THEN 'pending_template'
                     ELSE apology_status END,
                   last_error=NULL
               WHERE cita_id=$1`,
              [notification.cita_id, delivery.providerMessageId, delivery.inasistencias]
            )
          } else if (kind === 'automatic_ban') {
            await sendAutomaticBanNow(notification)
            providerAccepted = true
            await pool.query(
              `UPDATE auto_inasistencia_notificaciones
               SET ban_sent_at=now(), ban_delivery_status='sent', last_error=NULL
               WHERE cita_id=$1`,
              [notification.cita_id]
            )
          }
          claimedDeliveryColumn = ''
          providerAccepted = false
        } catch (error) {
          if (claimedDeliveryColumn) {
            const deliveryStatus = error.deliveryUnknown === true || providerAccepted
              ? 'unknown'
              : 'pending'
            await pool.query(
              `UPDATE auto_inasistencia_notificaciones
               SET ${claimedDeliveryColumn}=$2, last_error=$3 WHERE cita_id=$1`,
              [notification.cita_id, deliveryStatus,
                String(error.message || error).slice(0, 500)]
            ).catch(() => {})
          }
          const outcome = error.deliveryUnknown === true || providerAccepted
            ? 'entrega incierta; se detienen los reintentos automáticos para evitar duplicados'
            : 'rechazada antes de la aceptación; se reintentará'
          console.error(`Notificación de inasistencia ${outcome}:`, notification.cita_id, error.message)
          break
        } finally {
          if (advisoryLockHeld) {
            const unlockResult = await queueLockClient.query(
              'SELECT pg_advisory_unlock(720124, 2) AS unlocked'
            ).catch(() => null)
            advisoryLockHeld = false
            if (!unlockResult?.rows[0]?.unlocked) {
              queueLockClient.release(new Error('No se liberó el bloqueo de la cola de inasistencias.'))
              queueLockClient = null
            }
          }
        }
      }
    }
  } catch (error) {
    console.error('No se pudo consultar la cola de notificaciones de inasistencia:', error.message)
  } finally {
    if (advisoryLockHeld && queueLockClient) {
      await queueLockClient.query('SELECT pg_advisory_unlock(720124, 2)').catch(() => {})
    }
    queueLockClient?.release()
    noShowNotificationFlushRunning = false
  }
}

let noShowCalendarColorFlushRunning = false
async function flushNoShowCalendarColorQueue() {
  if (noShowCalendarColorFlushRunning) return
  noShowCalendarColorFlushRunning = true
  try {
    const result = await clientesPool.query(
      `SELECT id::text AS cita_id, google_event_id, status_cita
       FROM citas
       WHERE NULLIF(google_event_id,'') IS NOT NULL
         AND ((status_cita='inasistencia' AND estado_recordatorio IS DISTINCT FROM 'inasistencia_pintado')
           OR (status_cita='finalizada' AND estado_recordatorio='inasistencia_color_clear_pending'))
       ORDER BY inicio
       LIMIT 25`
    )
    for (const cita of result.rows) {
      try {
        if (cita.status_cita === 'inasistencia') {
          await colorNoShowEventNow(cita.cita_id, cita.google_event_id)
          await clientesPool.query(
            `UPDATE citas SET estado_recordatorio='inasistencia_pintado'
             WHERE id=$1 AND status_cita='inasistencia' AND google_event_id=$2`,
            [cita.cita_id, cita.google_event_id]
          )
        } else {
          await clearNoShowEventColorNow(cita.cita_id, cita.google_event_id)
          await clientesPool.query(
            `UPDATE citas SET estado_recordatorio='apagado'
             WHERE id=$1 AND status_cita='finalizada'
               AND estado_recordatorio='inasistencia_color_clear_pending' AND google_event_id=$2`,
            [cita.cita_id, cita.google_event_id]
          )
        }
      } catch (error) {
        console.error('Color de Calendar pendiente; se reintentará:', cita.cita_id, error.message)
      }
    }
  } catch (error) {
    console.error('No se pudo consultar la cola de colores de inasistencia:', error.message)
  } finally {
    noShowCalendarColorFlushRunning = false
  }
}

// ---- Endpoints POS (existentes) ----

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' })
})

// Chatbot-only endpoint: persist an appeal against the exact WhatsApp no-show template.
// The provider message ID is the immutable link between the button callback and cita_id.
app.post('/internal/no-show-appeals/start', async (req, res) => {
  if (String(req.headers['x-notify-token'] || '') !== NOTIFY_TOKEN) {
    return res.status(401).json({error:'No autorizado.'})
  }
  const normalized = normalizeNoShowAppealStartInput(req.body || {})
  if (!normalized.ok) return res.status(400).json({error:normalized.error})
  const {telefono} = normalized.value
  let providerMessageId = normalized.value.providerMessageId
  let citaClient = null
  let citaTransactionOpen = false
  try {
    let source
    if (providerMessageId) {
      const sourceResult = await pool.query(
        `SELECT cita_id::text AS cita_id, telefono, inicio, provider_message_id
         FROM auto_inasistencia_notificaciones
         WHERE provider_message_id=$1 AND inasistencia_sent_at IS NOT NULL
           AND cancelled_at IS NULL
           AND regexp_replace(telefono, '\\D', '', 'g')=$2
         LIMIT 2`,
        [providerMessageId, telefono]
      )
      if (sourceResult.rows.length !== 1) {
        return res.status(409).json({
          ok:false, error:'No pude identificar la notificación exacta de inasistencia.',
        })
      }
      source = sourceResult.rows[0]
    } else {
      // WhatsApp/Chatwoot quick-reply callbacks can omit
      // in_reply_to_external_id. Resolve only if this customer has exactly
      // one recently delivered, eligible no-show with a current inasistencia.
      const candidatesResult = await pool.query(
        `SELECT cita_id::text AS cita_id, telefono, inicio, provider_message_id
         FROM auto_inasistencia_notificaciones
         WHERE inasistencia_sent_at IS NOT NULL
           AND provider_message_id IS NOT NULL
           AND cancelled_at IS NULL
           AND regexp_replace(telefono, '\\D', '', 'g')=$1
           AND inicio >= now() - interval '24 hours'
           AND inicio <= now()
         ORDER BY inicio DESC
         LIMIT 51`,
        [telefono]
      )
      if (candidatesResult.rows.length > 50) {
        return res.json({ok:false,error_code:'appeal_ambiguous'})
      }
      const now = Date.now()
      const eligibleCandidates = candidatesResult.rows.filter(source =>
        noShowAppealWindow({appointmentStart:source.inicio,now}).eligible)
      const candidateIds = eligibleCandidates.map(source => source.cita_id)
      let activeNoShowIds = new Set()
      if (candidateIds.length) {
        const activeCitas = await clientesPool.query(
          `SELECT id::text AS id
           FROM citas
           WHERE id=ANY($1::bigint[])
             AND regexp_replace(cliente_telefono, '\\D', '', 'g')=$2
             AND status_cita='inasistencia'`,
          [candidateIds, telefono]
        )
        activeNoShowIds = new Set(activeCitas.rows.map(row => String(row.id)))
      }
      const selection = selectUniqueNoShowAppealSource(
        eligibleCandidates.filter(source => activeNoShowIds.has(String(source.cita_id)))
      )
      if (!selection.ok) return res.json({ok:false,error_code:selection.reason})
      source = selection.source
      providerMessageId = String(source.provider_message_id || '').trim()
      if (!providerMessageId) {
        return res.json({ok:false,error_code:'appeal_not_found'})
      }
    }
    citaClient = await clientesPool.connect()
    await citaClient.query('BEGIN')
    citaTransactionOpen = true
    const citaResult = await citaClient.query(
      `SELECT id, cliente_telefono, inicio, status_cita, clock_timestamp() AS checked_at
       FROM citas WHERE id=$1 AND cliente_telefono=$2 FOR SHARE`,
      [source.cita_id, source.telefono]
    )
    const cita = citaResult.rows[0]
    if (!matchesNoShowAppealSource({source,cita,telefono,providerMessageId})) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(409).json({
        ok:false, error:'La cita asociada ya no está marcada como inasistencia.',
      })
    }

    const existingResult = await pool.query(
      `SELECT cita_id::text AS cita_id, cliente_telefono, cita_inicio, initiated_at
       FROM no_show_appeal_initiations WHERE provider_message_id=$1`,
      [providerMessageId]
    )
    const existing = existingResult.rows[0]
    if (existing && (String(existing.cita_id) !== String(cita.id)
        || normalizePhone(existing.cliente_telefono) !== normalizePhone(cita.cliente_telefono)
        || new Date(existing.cita_inicio).getTime() !== new Date(cita.inicio).getTime())) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(409).json({ok:false,error:'El inicio de apelación no coincide con esta cita.'})
    }
    const eligibility = noShowAppealWindow({
      appointmentStart:cita.inicio,
      now:existing?.initiated_at || cita.checked_at,
    })
    if (!eligibility.deadline) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(409).json({ok:false,error:'La fecha programada de la cita no es válida.'})
    }
    if (existing) {
      await citaClient.query('COMMIT')
      citaTransactionOpen = false
      return res.json({
        ok:true, eligible:eligibility.eligible, alreadyInitiated:true,
        reason:eligibility.reason, appointmentStart:new Date(cita.inicio).toISOString(),
        deadline:eligibility.deadline, providerMessageId,
      })
    }
    if (!eligibility.eligible) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.json({
        ok:true, eligible:false, reason:'appeal_expired',
        appointmentStart:new Date(cita.inicio).toISOString(), deadline:eligibility.deadline,
        providerMessageId,
      })
    }

    const inserted = await pool.query(
      `INSERT INTO no_show_appeal_initiations
         (provider_message_id,cita_id,cliente_telefono,cita_inicio,initiated_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (provider_message_id) DO NOTHING
       RETURNING provider_message_id`,
      [providerMessageId,cita.id,cita.cliente_telefono,cita.inicio,cita.checked_at]
    )
    if (!inserted.rows.length) {
      const concurrent = await pool.query(
        `SELECT cita_id::text AS cita_id, cliente_telefono, cita_inicio, initiated_at
         FROM no_show_appeal_initiations WHERE provider_message_id=$1`,
        [providerMessageId]
      )
      const row = concurrent.rows[0]
      if (!row || String(row.cita_id) !== String(cita.id)
          || normalizePhone(row.cliente_telefono) !== normalizePhone(cita.cliente_telefono)
          || new Date(row.cita_inicio).getTime() !== new Date(cita.inicio).getTime()) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.status(409).json({ok:false,error:'El inicio de apelación ya está vinculado a otra cita.'})
      }
      const priorEligibility = noShowAppealWindow({
        appointmentStart:cita.inicio, now:row.initiated_at,
      })
      if (!priorEligibility.eligible) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.json({
          ok:true, eligible:false, reason:'appeal_expired',
          appointmentStart:new Date(cita.inicio).toISOString(), deadline:priorEligibility.deadline,
          providerMessageId,
        })
      }
    }
    await citaClient.query('COMMIT')
    citaTransactionOpen = false
    return res.json({
      ok:true, eligible:true, alreadyInitiated:false,
      appointmentStart:new Date(cita.inicio).toISOString(), deadline:eligibility.deadline,
      providerMessageId,
    })
  } catch (error) {
    if (citaTransactionOpen) await citaClient.query('ROLLBACK').catch(() => {})
    console.error('POST /internal/no-show-appeals/start error:',error.message)
    return res.status(500).json({ok:false,error:'No se pudo verificar el plazo de apelación.'})
  } finally {
    citaClient?.release()
  }
})

app.post('/internal/no-show-appeals', async (req, res) => {
  if (String(req.headers['x-notify-token'] || '') !== NOTIFY_TOKEN) {
    return res.status(401).json({ error: 'No autorizado.' })
  }
  const normalized=normalizeNoShowAppealInput(req.body||{})
  if(!normalized.ok)return res.status(400).json({error:normalized.error})
  const {telefono,providerMessageId,justificacion}=normalized.value

  let citaClient = null
  let appealClient = null
  let citaTransactionOpen = false
  let appealTransactionOpen = false
  try {
    // Exact provider ID prevents attaching an explanation to a different no-show
    // when a customer has received several notifications.
    let source = await pool.query(
      `SELECT cita_id::text AS cita_id, telefono, inicio, provider_message_id
       FROM auto_inasistencia_notificaciones
       WHERE provider_message_id=$1 AND cancelled_at IS NULL
         AND regexp_replace(telefono, '\\D', '', 'g')=$2
       LIMIT 2`,
      [providerMessageId, telefono]
    )
    // Legacy notices sent before provider IDs were persisted can only be linked
    // when this customer has exactly one unlinked, delivered no-show notice.
    if(source.rows.length===0) {
      const legacy=await pool.query(
        `SELECT cita_id::text AS cita_id, telefono, inicio, NULL::text AS provider_message_id
         FROM auto_inasistencia_notificaciones
         WHERE provider_message_id IS NULL AND inasistencia_sent_at IS NOT NULL AND cancelled_at IS NULL
           AND regexp_replace(telefono, '\\D', '', 'g')=$1
         ORDER BY inicio DESC LIMIT 2`,[telefono])
      if(legacy.rows.length===1)source={rows:legacy.rows.map(row=>({...row,legacy_unique:true}))}
    }
    if (source.rows.length !== 1) {
      return res.status(409).json({
        error: 'No pude identificar la inasistencia exacta de esta notificación. No se guardó la apelación.',
      })
    }
    const sourceNoShow = source.rows[0]
    citaClient = await clientesPool.connect()
    await citaClient.query('BEGIN')
    citaTransactionOpen = true
    const citaResult = await citaClient.query(
      `SELECT id, cliente_telefono, inicio, status_cita
       FROM citas WHERE id=$1 AND cliente_telefono=$2 FOR SHARE`,
      [sourceNoShow.cita_id, sourceNoShow.telefono]
    )
    const cita = citaResult.rows[0]
    if (!matchesNoShowAppealSource({source:sourceNoShow,cita,telefono,providerMessageId})) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(409).json({ error: 'La cita asociada ya no está marcada como inasistencia.' })
    }

    const initiationResult = await pool.query(
      `SELECT cita_id::text AS cita_id, cliente_telefono, cita_inicio, initiated_at
       FROM no_show_appeal_initiations WHERE provider_message_id=$1`,
      [providerMessageId]
    )
    const initiation = initiationResult.rows[0]
    const initiationWindow = initiation && noShowAppealWindow({
      appointmentStart:cita.inicio,
      now:initiation.initiated_at,
    })
    if (!initiation || String(initiation.cita_id) !== String(cita.id)
        || normalizePhone(initiation.cliente_telefono) !== normalizePhone(cita.cliente_telefono)
        || new Date(initiation.cita_inicio).getTime() !== new Date(cita.inicio).getTime()
        || !initiationWindow?.eligible) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(409).json({
        error:'La apelación no se inició dentro del plazo de 24 horas o no corresponde a esta cita.',
        error_code:'appeal_not_started_in_time',
      })
    }

    appealClient = await pool.connect()
    await appealClient.query('BEGIN')
    appealTransactionOpen = true
    const inserted = await appealClient.query(
      `INSERT INTO no_show_appeals
         (cita_id, cita_inicio, cliente_telefono, provider_message_id, justificacion)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (provider_message_id) DO NOTHING
       RETURNING id, cita_id, cita_inicio, cliente_telefono, provider_message_id, justificacion, status, created_at,
                 report_sent_at, report_status, report_error`,
      [cita.id, cita.inicio, cita.cliente_telefono, providerMessageId, justificacion]
    )
    let appeal = inserted.rows[0]
    const duplicate = !appeal
    if (!appeal) {
      const existing = await appealClient.query(
         `SELECT id, cita_id, cita_inicio, cliente_telefono, provider_message_id, justificacion, status, created_at,
                 report_sent_at, report_status, report_error
         FROM no_show_appeals WHERE provider_message_id=$1 FOR UPDATE`,
        [providerMessageId]
      )
      appeal = existing.rows[0]
      if (!appeal || String(appeal.cita_id) !== String(cita.id)
          || appeal.cliente_telefono !== cita.cliente_telefono) {
        throw new Error('El ID de notificación ya está relacionado con otra apelación.')
      }
    }
    if (!duplicate) {
      await appealClient.query(
        `INSERT INTO admin_audit (admin_user, accion, cliente_telefono, cita_id, detalle)
         VALUES ('chatbot','apelacion_inasistencia',$1,$2,$3::jsonb)`,
        [cita.cliente_telefono, cita.id, JSON.stringify({appealId: appeal.id,
          providerMessageId, justificacion})]
      )
    }
    await appealClient.query('COMMIT')
    appealTransactionOpen = false
    await citaClient.query('COMMIT')
    citaTransactionOpen = false
    return res.json({
      ok: true,
      duplicate,
      appealId: Number(appeal.id),
      citaId: Number(appeal.cita_id),
      appointmentStart: new Date(cita.inicio).toISOString(),
      status: appeal.status,
      reportSentAt: appeal.report_sent_at || null,
      reportStatus: appeal.report_status || (appeal.report_sent_at ? 'sent' : 'pending'),
      reportError: appeal.report_error || null,
    })
  } catch (error) {
    if (appealTransactionOpen) await appealClient.query('ROLLBACK').catch(() => {})
    if (citaTransactionOpen) await citaClient.query('ROLLBACK').catch(() => {})
    console.error('POST /internal/no-show-appeals error:', error.message)
    return res.status(500).json({ error: 'No se pudo guardar la justificación de la apelación.' })
  } finally {
    appealClient?.release()
    citaClient?.release()
  }
})

app.post('/internal/no-show-appeals/:id/report-sent', async (req, res) => {
  if (String(req.headers['x-notify-token'] || '') !== NOTIFY_TOKEN) {
    return res.status(401).json({error:'No autorizado.'})
  }
  const id=Number(req.params.id)
  const providerMessageId=String(req.body?.providerMessageId||'').trim()
  if(!Number.isSafeInteger(id)||id<=0||!providerMessageId) {
    return res.status(400).json({error:'Identificadores de apelación inválidos.'})
  }
  try {
    const result=await pool.query(
      `UPDATE no_show_appeals
       SET report_sent_at=COALESCE(report_sent_at,now()),report_status='sent',report_error=NULL
       WHERE id=$1 AND provider_message_id=$2 AND report_status IN ('sending','sent')
       RETURNING id,report_sent_at,report_status`,[id,providerMessageId])
    if(!result.rows.length)return res.status(404).json({error:'No se encontró la apelación correspondiente.'})
    return res.json({ok:true,appealId:Number(result.rows[0].id),reportSentAt:result.rows[0].report_sent_at,
      reportStatus:result.rows[0].report_status})
  } catch(error) {
    console.error('POST /internal/no-show-appeals/:id/report-sent error:',error.message)
    return res.status(500).json({error:'No se pudo confirmar el envío del reporte.'})
  }
})

app.post('/internal/no-show-appeals/:id/claim-report', async (req, res) => {
  if (String(req.headers['x-notify-token'] || '') !== NOTIFY_TOKEN) {
    return res.status(401).json({error:'No autorizado.'})
  }
  const id=Number(req.params.id)
  const providerMessageId=String(req.body?.providerMessageId||'').trim()
  if(!Number.isSafeInteger(id)||id<=0||!providerMessageId) {
    return res.status(400).json({error:'Identificadores de apelación inválidos.'})
  }
  try {
    const claimed=await pool.query(
      `UPDATE no_show_appeals
       SET report_status='sending',report_started_at=now(),report_error=NULL
       WHERE id=$1 AND provider_message_id=$2 AND report_status='pending' AND report_sent_at IS NULL
       RETURNING id,report_status`,[id,providerMessageId])
    if(claimed.rows.length) {
      return res.json({ok:true,claimed:true,appealId:Number(claimed.rows[0].id),reportStatus:'sending'})
    }
    const existing=await pool.query(
      `SELECT id,report_status,report_sent_at FROM no_show_appeals
       WHERE id=$1 AND provider_message_id=$2`,[id,providerMessageId])
    if(!existing.rows.length)return res.status(404).json({error:'No se encontró la apelación correspondiente.'})
    return res.json({ok:true,claimed:false,appealId:Number(existing.rows[0].id),
      reportStatus:existing.rows[0].report_status,reportSentAt:existing.rows[0].report_sent_at||null})
  } catch(error) {
    console.error('POST /internal/no-show-appeals/:id/claim-report error:',error.message)
    return res.status(500).json({error:'No se pudo reclamar el envío del reporte.'})
  }
})

app.post('/internal/no-show-appeals/:id/report-failed', async (req, res) => {
  if (String(req.headers['x-notify-token'] || '') !== NOTIFY_TOKEN) {
    return res.status(401).json({error:'No autorizado.'})
  }
  const id=Number(req.params.id)
  const providerMessageId=String(req.body?.providerMessageId||'').trim()
  const error=String(req.body?.error||'').trim().slice(0,500)
  if(!Number.isSafeInteger(id)||id<=0||!providerMessageId) {
    return res.status(400).json({error:'Identificadores de apelación inválidos.'})
  }
  try {
    const result=await pool.query(
      `UPDATE no_show_appeals SET report_status='failed',report_error=$3
       WHERE id=$1 AND provider_message_id=$2 AND report_status IN ('sending','failed')
       RETURNING id,report_status,report_error`,[id,providerMessageId,error||'No se confirmó el envío al equipo.'])
    if(!result.rows.length)return res.status(409).json({error:'La apelación no está en estado de envío.'})
    return res.json({ok:true,appealId:Number(result.rows[0].id),reportStatus:result.rows[0].report_status})
  } catch(error) {
    console.error('POST /internal/no-show-appeals/:id/report-failed error:',error.message)
    return res.status(500).json({error:'No se pudo guardar el estado del reporte.'})
  }
})

app.post('/api/auth', async (req, res) => {
  const pin = String(req.body?.pin || '')
  const role = roleForPin(pin, ADMIN_PIN, GERENTE_PIN)
  if (role === 'gerente') {
    const instant = Date.now()
    const horario = checkAccessHours(instant, {
      openAt: GERENTE_HORA_ABRE,
      closeAt: GERENTE_HORA_CIERRA,
    })
    if (!horario.open) {
      try {
        await writeManagerAudit({ role, action: 'bloqueado_horario' })
      } catch (error) {
        console.error('No se pudo guardar la auditoría de acceso:', error?.code || 'error')
      }
      return res.status(403).json({
        error_code: 'fuera_de_horario',
        error: 'El acceso del gerente está disponible de 9:00 a. m. a 7:00 p. m.',
        abre_a: horario.abreA,
        cierra_a: horario.cierraA,
        reabre_en: horario.reabreEn,
        servidor_ahora: new Date(instant).toISOString(),
      })
    }
    return res.json({
      role,
      permissions: permissionsForRole(role),
      horario: managerLoginResponse({
        now: instant,
        openAt: GERENTE_HORA_ABRE,
        closeAt: GERENTE_HORA_CIERRA,
      }),
    })
  }
  if (role === 'admin') return res.json({ role, permissions: permissionsForRole(role) })
  return res.status(401).json({ error: 'PIN incorrecto.' })
})

app.get('/api/state', requireAdmin, managerHoursGuard, sanitizeManagerResponse, async (req, res) => {
  try {
    const result = await pool.query('SELECT data, reset_epoch FROM pos_state WHERE id = 1')
    let data = await addVisitRegistrationMetadata(result.rows[0]?.data ?? {})
    if (req.adminRol === 'gerente') data = redactPosStateForManager(data)
    res.set('x-pos-reset-epoch', String(result.rows[0]?.reset_epoch ?? 0))
    res.json(data)
  } catch (err) {
    console.error('GET /api/state error:', err.message)
    res.status(500).json({ error: 'No se pudo leer el estado' })
  }
})

app.put('/api/state', requireAdmin, managerHoursGuard, sanitizeManagerRequest, sanitizeManagerResponse, async (req, res) => {
  try {
    let data = req.body ?? {}
    if (typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ error: 'El cuerpo debe ser un objeto JSON' })
    }

    // El gerente opera tickets y cierres, pero no recibe ni modifica gastos o
    // atribuciones individuales históricas; conserva los participantes de servicio.
    const current = await pool.query('SELECT data FROM pos_state WHERE id = 1')
    const prevData = current.rows[0]?.data ?? {}
    if (req.adminRol === 'gerente') data = mergeManagerPosState(prevData, data)
    data = preserveMissingBarberMetadata(prevData, data)
    const voidedVisits = await pool.query('SELECT ticket_id FROM pos_visits WHERE voided_at IS NOT NULL')
    data = removeTicketsByIdFromPosState(data, new Set(voidedVisits.rows.map((row) => String(row.ticket_id))))
    data = stripBarberAssignmentsFromPosState(data)
    const barberSelectionError = validateTicketParticipantState(data)
    if (barberSelectionError) return res.status(400).json({ error: barberSelectionError })
    const expenseError = validateExpenseState(data)
    if (expenseError) return res.status(400).json({ error: expenseError })
    const closingError = normalizeClosingTotals(data)
    if (closingError) return res.status(400).json({ error: closingError })
    const correctionError = await validateVisitCorrections(data, req.adminRol)
    if (correctionError) return res.status(409).json({ error: correctionError })

    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const epochResult = await client.query('SELECT reset_epoch FROM pos_state WHERE id=1 FOR UPDATE')
      const resetEpoch = Number(epochResult.rows[0]?.reset_epoch ?? 0)
      if (!isPosStateResetEpochCurrent(req.headers['x-pos-reset-epoch'], resetEpoch)) {
        await client.query('ROLLBACK')
        return res.status(409).json({
          code: 'STATE_RESET',
          error: 'Caja se reinició en otra sesión. Recarga para cargar los datos actuales.',
        })
      }
      const serialized = JSON.stringify(data)
      await client.query(
        `UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1`,
        [serialized]
      )
      await client.query(
        `WITH ticket_rows AS (
           SELECT entry.key AS visit_date, ticket.value AS ticket
           FROM jsonb_each($1::jsonb) AS entry
           CROSS JOIN LATERAL jsonb_array_elements(COALESCE(entry.value->'tickets', '[]'::jsonb)) AS ticket(value)
           WHERE NULLIF(ticket.value->>'id', '') IS NOT NULL
         )
          UPDATE pos_visits visit
          SET visit_date=ticket_rows.visit_date::date,
             appointment_id=COALESCE(visit.appointment_id, NULLIF(ticket_rows.ticket->>'appointmentId', '')::bigint),
             client_phone=COALESCE(NULLIF(ticket_rows.ticket->>'clientPhone', ''), visit.client_phone),
             client_name=COALESCE(NULLIF(ticket_rows.ticket->>'clientName', ''), visit.client_name),
             ticket_data=ticket_rows.ticket
          FROM ticket_rows
          WHERE visit.ticket_id=ticket_rows.ticket->>'id'
            AND visit.voided_at IS NULL
           AND (visit.ticket_data IS DISTINCT FROM ticket_rows.ticket
             OR visit.visit_date IS DISTINCT FROM ticket_rows.visit_date::date)`,
        [serialized]
      )
      await client.query('COMMIT')
      res.set('x-pos-reset-epoch', String(resetEpoch))
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
    res.json({ ok: true })
  } catch (err) {
    console.error('PUT /api/state error:', err.message)
    res.status(500).json({ error: 'No se pudo guardar el estado' })
  }
})

// ---- API de administración de clientes/citas (requiere PIN) ----

const router = express.Router()
router.use(requireAdmin, managerHoursGuard, sanitizeManagerRequest, sanitizeManagerResponse, adminRouteGuard)

const chatService = createChatService({
  chatwoot: createChatwootClient({
    baseUrl: CHATWOOT_BASE_URL,
    attachmentPublicUrl: process.env.CHATWOOT_ATTACHMENT_PUBLIC_URL || '',
    accountId: CHATWOOT_ACCOUNT_ID,
    token: process.env.CHATWOOT_API_TOKEN || '',
  }),
  clientesPool,
  pool,
  inboxId: CHATWOOT_INBOX_ID || null,
  allowlist: parseAllowlist(process.env.CHAT_SEND_ALLOWLIST),
  botPauseMinutes: Number.isFinite(CHAT_BOT_PAUSE_MINUTES) && CHAT_BOT_PAUSE_MINUTES > 0 ? CHAT_BOT_PAUSE_MINUTES : 15,
  gerenteChatMinutes: GERENTE_CHAT_MINUTOS,
  maxUploadBytes: Math.min(100, Math.max(1, Number.parseInt(process.env.CHAT_MAX_UPLOAD_MB || '100', 10) || 100))
    * 1024 * 1024,
  convertAudio: createChatAudioConverter({ ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg' }),
  writeAudit: writeManagerAudit,
})
const chatMaxUploadMb = Math.min(100, Math.max(1, Number.parseInt(process.env.CHAT_MAX_UPLOAD_MB || '100', 10) || 100))
const parseChatUpload = (req, res, next) => express.raw({
  type: 'multipart/form-data',
  // El margen cubre boundary y campos de texto además del archivo.
  limit: `${chatMaxUploadMb + 1}mb`,
})(req, res, (error) => {
  if (!error) return next()
  const tooLarge = error.status === 413 || error.type === 'entity.too.large'
  return res.status(tooLarge ? 413 : 400).json({
    error: tooLarge ? `El archivo supera el límite de ${chatMaxUploadMb} MB.` : 'No se pudo leer el archivo.',
    code: tooLarge ? 'archivo_demasiado_grande' : 'archivo_invalido',
  })
})
const chatEventSecret = process.env.CHATWOOT_WEBHOOK_SECRET || ''
const chatEventBroker = createChatEventBroker({
  configured: Buffer.byteLength(chatEventSecret) >= 32,
})
registerChatRoutes(router, chatService, {
  eventBroker: chatEventBroker,
  uploadParser: parseChatUpload,
  maxUploadBytes: chatMaxUploadMb * 1024 * 1024,
})
const aiAssistant = createAiAssistant({
  pool,
  apiKey: process.env.OPENAI_API_KEY || '',
  model: process.env.OPENAI_MODEL || '',
  baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  dailyLimit: Number.parseInt(process.env.AI_DAILY_LIMIT_PER_ROLE || '100', 10) || 100,
  timeoutMs: Number.parseInt(process.env.AI_TIMEOUT_MS || '20000', 10) || 20_000,
  writeAudit: writeManagerAudit,
})
registerAiRoutes(router, { chatService, assistant: aiAssistant })
app.post('/webhooks/chatwoot/:token', createChatwootWebhookHandler({
  secret: chatEventSecret,
  broker: chatEventBroker,
}))

// Fallos del bot (solo administrador): lee el monitor de n8n y cambia el estado de los casos.
registerBotFallosRoutes(router, createBotFallosService({ clientesPool, pool }))

router.post('/reset-state', async (req, res) => {
  if (req.adminRol !== 'admin') return res.status(403).json({error: 'Solo admin puede reiniciar Caja.'})
  if (roleForPin(String(req.body?.confirmPin || ''), ADMIN_PIN, GERENTE_PIN) !== 'admin') {
    return res.status(403).json({error: 'Se requiere el PIN de administración para confirmar.'})
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const stateResult = await client.query('SELECT data FROM pos_state WHERE id=1 FOR UPDATE')
    const state = stateResult.rows[0]?.data || {}
    const ticketsVoided = Object.values(state).reduce((sum, record) => (
      sum + (Array.isArray(record?.tickets) ? record.tickets.length : 0)
    ), 0)
    const expensesRemoved = Object.values(state).reduce((sum, record) => (
      sum + (Array.isArray(record?.expenses) ? record.expenses.length : 0)
    ), 0)
    const visits = await client.query(
      `UPDATE pos_visits
       SET voided_at=now(), voided_by='admin', void_reason='Caja reiniciada por admin'
       WHERE voided_at IS NULL RETURNING id`
    )
    const retardos = await client.query(
      `UPDATE retardos_barberos
       SET voided_at=now(), voided_by='admin', void_reason='Caja reiniciada por admin'
       WHERE voided_at IS NULL RETURNING id`
    )
    const reset = await client.query(
      `UPDATE pos_state SET data='{}'::jsonb, reset_epoch=reset_epoch+1, updated_at=now()
       WHERE id=1 RETURNING reset_epoch`
    )
    await client.query(
      `INSERT INTO pos_reset_audit
         (reset_by, tickets_voided, expenses_removed, visits_voided, retardos_voided)
       VALUES ($1,$2,$3,$4,$5)`,
      ['admin', ticketsVoided, expensesRemoved, visits.rowCount || 0, retardos.rowCount || 0]
    )
    await client.query('COMMIT')
    res.set('x-pos-reset-epoch', String(reset.rows[0]?.reset_epoch ?? 0))
    return res.json({ok: true, ticketsVoided, expensesRemoved, visitsVoided: visits.rowCount || 0,
      retardosVoided: retardos.rowCount || 0, resetEpoch: Number(reset.rows[0]?.reset_epoch || 0)})
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('POST /api/admin/reset-state error:', error.message)
    return res.status(500).json({error: 'No se pudieron reiniciar los datos de Caja.'})
  } finally {
    client.release()
  }
})

// GET /api/admin/waitlist
// Lista de espera agrupada por día (hoy + 7 días). Cada día trae los clientes
// en espera con su estado, y cuántos agendaron desde la cola.
router.get('/waitlist', async (req, res) => {
  try {
    // Fecha de hoy en zona horaria de México (YYYY-MM-DD)
    const hoyStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const { rows } = await clientesPool.query(
      `SELECT w.id, w.cliente_telefono, w.requested_date::text AS requested_date,
              CASE
                WHEN w.status IN ('waiting','notified') AND COALESCE(b.booked_from_waitlist, false)
                  THEN 'fulfilled'
                WHEN w.status IN ('waiting','notified') AND COALESCE(b.booked_other_way, false)
                  THEN 'booked_other'
                ELSE w.status
              END AS status,
              w.status AS stored_status,
              w.offered_time,
              (SELECT COALESCE(jsonb_agg(history.offer - 'providerMessageId' ORDER BY history.ordinality),'[]'::jsonb)
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(COALESCE(w.offered_times,'[]'::jsonb))='array'
                      THEN COALESCE(w.offered_times,'[]'::jsonb) ELSE '[]'::jsonb END
               ) WITH ORDINALITY AS history(offer,ordinality)) AS offered_times,
              w.notified_at, w.created_at,
               COALESCE((SELECT history.offer->>'deliveryStatus'='accepted'
                FROM jsonb_array_elements(
                  CASE WHEN jsonb_typeof(COALESCE(w.offered_times,'[]'::jsonb))='array'
                       THEN COALESCE(w.offered_times,'[]'::jsonb) ELSE '[]'::jsonb END
                ) WITH ORDINALITY AS history(offer,ordinality)
                ORDER BY history.ordinality DESC LIMIT 1),false) AS notification_accepted,
              (SELECT history.offer->>'deliveryStatus'
               FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(COALESCE(w.offered_times,'[]'::jsonb))='array'
                      THEN COALESCE(w.offered_times,'[]'::jsonb) ELSE '[]'::jsonb END
               ) WITH ORDINALITY AS history(offer,ordinality)
               ORDER BY history.ordinality DESC LIMIT 1) AS latest_offer_delivery_status,
              u.nombre,
              CASE
                WHEN w.status='fulfilled' OR COALESCE(b.booked_from_waitlist,false) THEN true
                WHEN w.status IN ('cancelled','expired')
                  AND CASE WHEN jsonb_typeof(COALESCE(w.offered_times,'[]'::jsonb))='array'
                           THEN jsonb_array_length(COALESCE(w.offered_times,'[]'::jsonb))>0 ELSE false END
                  THEN NULL
                ELSE false
              END AS agendo
       FROM waitlist w
       LEFT JOIN LATERAL (
         SELECT u0.nombre
         FROM usuarios_chatbot u0
         WHERE regexp_replace(u0.telefono, '\\D', '', 'g')
             = regexp_replace(w.cliente_telefono, '\\D', '', 'g')
         ORDER BY (u0.telefono = w.cliente_telefono) DESC, u0.telefono
         LIMIT 1
       ) u ON true
       LEFT JOIN LATERAL (
         SELECT
           bool_or(c.source = 'waitlist:' || w.id::text OR (
             c.source = 'waitlist' AND EXISTS (
               SELECT 1 FROM jsonb_array_elements(
                 CASE WHEN jsonb_typeof(COALESCE(w.offered_times,'[]'::jsonb))='array'
                      THEN COALESCE(w.offered_times,'[]'::jsonb) ELSE '[]'::jsonb END
               ) AS offer(item)
               WHERE left(offer.item->>'slotKey',16)=
                 to_char(c.inicio AT TIME ZONE 'America/Mexico_City','YYYY-MM-DD"T"HH24:MI')
             )
           )) AS booked_from_waitlist,
           bool_or(c.status_cita='pendiente' AND c.fin>now()
             AND NULLIF(c.google_event_id,'') IS NOT NULL) AS booked_other_way
         FROM citas c
         WHERE regexp_replace(c.cliente_telefono, '\\D', '', 'g')
                 = regexp_replace(w.cliente_telefono, '\\D', '', 'g')
           AND (c.inicio AT TIME ZONE 'America/Mexico_City')::date=w.requested_date
       ) b ON true
       WHERE w.requested_date >= $1::date
         AND w.requested_date <= ($1::date + 7)
       ORDER BY w.requested_date, w.created_at, w.id`,
      [hoyStr]
    )

    // Agrupa por día, generando los 8 días aunque no haya filas
    const dias = []
    for (let i = 0; i <= 7; i++) {
      const d = new Date(`${hoyStr}T12:00:00Z`)
      d.setUTCDate(d.getUTCDate() + i)
      const key = d.toISOString().slice(0, 10)
      dias.push({
        date: key,
        label: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : '',
        dateLabel: d.toLocaleDateString('es-MX', {
          timeZone: 'UTC',
          weekday: 'long',
          day: 'numeric',
          month: 'short',
        }),
        count: 0,
        activeCount: 0,
        historyCount: 0,
        agendados: 0,
        clients: [],
      })
    }

    const porDia = new Map(dias.map((d) => [d.date, d]))
    const agendadosPorDia = new Map(dias.map((d) => [d.date, new Set()]))

    rows.forEach((r) => {
      const dia = porDia.get(String(r.requested_date).slice(0, 10))
      if (!dia) return
      dia.clients.push({
        id: String(r.id),
        ...(req.adminRol === 'admin' ? { telefono: r.cliente_telefono } : {}),
        nombre: req.adminRol === 'admin' ? r.nombre || null : null,
        status: r.status,
        stored_status: r.stored_status,
        offered_time: r.offered_time || null,
        offered_times: Array.isArray(r.offered_times) ? r.offered_times : [],
        notified_at: r.notified_at || null,
         latest_offer_delivery_status: r.latest_offer_delivery_status || null,
        notification_accepted: !!r.notification_accepted,
        agendo: r.agendo == null ? null : !!r.agendo,
      })
      dia.count += 1
      if (r.status === 'waiting' || r.status === 'notified') dia.activeCount += 1
      if (r.agendo === true) agendadosPorDia.get(dia.date)?.add(
        String(r.cliente_telefono || '').replace(/\D/g, '')
      )
    })

    for (const dia of dias) {
      dia.historyCount = dia.count - dia.activeCount
      dia.agendados = agendadosPorDia.get(dia.date)?.size || 0
    }

    res.json({ ok: true, days: dias })
  } catch (err) {
    console.error('GET /api/admin/waitlist error:', err.message)
    res.status(500).json({ error: 'No se pudo obtener la lista de espera' })
  }
})

// GET /api/admin/clientes?search=&page=&limit=
// Lista de clientes con búsqueda por nombre (parcial) o teléfono (normalizado).
router.get('/clientes', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim()
    const page = Math.max(1, parseInt(req.query.page, 10) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20))
    const offset = (page - 1) * limit

    const digits = normalizePhone(search)
    const nameLike = `%${search}%`
    const phoneLike = `%${digits}%`

    const where = `WHERE
      (u.nombre ILIKE $1 OR $1 = '%%')
      OR
      (regexp_replace(u.telefono, '\\D', '', 'g') LIKE $2 AND $2 <> '%%')`

    const params = [nameLike, phoneLike, limit, offset]

    const countResult = await clientesPool.query(
      `SELECT COUNT(*)::int AS total
       FROM usuarios_chatbot u
       ${where}`,
      [nameLike, phoneLike]
    )

    const result = await clientesPool.query(
      `SELECT
         u.telefono,
         u.nombre,
         u.nombre_perfil_whatsapp,
         u.estado,
         u.inasistencias,
         u.citas_activas,
         u.citas_canceladas,
         u.total_citas,
         u.ultima_visita,
         u.fecha_creacion,
         (SELECT COUNT(*)::int FROM citas c WHERE c.cliente_telefono = u.telefono AND c.status_cita = 'finalizada') AS visitas,
         (SELECT COUNT(*)::int FROM citas c WHERE c.cliente_telefono = u.telefono AND c.status_cita = 'pendiente') AS citas_pendientes
       FROM usuarios_chatbot u
       ${where}
       ORDER BY u.ultima_visita DESC NULLS LAST, u.fecha_creacion DESC
       LIMIT $3 OFFSET $4`,
      params
    )

    res.json({
      data: result.rows,
      pagination: {
        page,
        limit,
        total: countResult.rows[0]?.total ?? 0,
        totalPages: Math.max(1, Math.ceil((countResult.rows[0]?.total ?? 0) / limit)),
      },
    })
  } catch (err) {
    console.error('GET /api/admin/clientes error:', err.message)
    res.status(500).json({ error: 'No se pudo consultar clientes' })
  }
})

// GET /api/admin/clientes/:telefono
// Perfil completo del cliente con contadores y citas.
router.get('/clientes/:telefono', async (req, res) => {
  try {
    const telefono = req.params.telefono

    const clientResult = await clientesPool.query(
      `SELECT telefono, nombre, nombre_perfil_whatsapp, estado,
              inasistencias, total_citas, citas_activas, citas_canceladas, ultima_visita,
              fecha_creacion, fecha_actualizacion, canal_registro, id_chatwoot
       FROM usuarios_chatbot WHERE telefono = $1`,
      [telefono]
    )
    if (clientResult.rows.length === 0) {
      return res.status(404).json({ error: 'Cliente no encontrado' })
    }
    const client = clientResult.rows[0]

    const statsResult = await clientesPool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status_cita = 'finalizada')::int AS finalizadas,
         COUNT(*) FILTER (WHERE status_cita = 'cancelada')::int AS canceladas,
         COUNT(*) FILTER (WHERE status_cita = 'inasistencia')::int AS inasistencias_citas,
         COUNT(*) FILTER (WHERE status_cita = 'pendiente')::int AS pendientes
       FROM citas WHERE cliente_telefono = $1`,
      [telefono]
    )

    const citasResult = await clientesPool.query(
      `SELECT id, inicio, fin, status_cita, fecha_creacion, estado_recordatorio
       FROM citas WHERE cliente_telefono = $1
       ORDER BY inicio DESC LIMIT 20`,
      [telefono]
    )
    const recentAppointmentIds = citasResult.rows.map((row) => Number(row.id)).filter(Number.isSafeInteger)
    const recentVisits = recentAppointmentIds.length
      ? await pool.query(
        `SELECT appointment_id::text AS appointment_id, ticket_id, registered_by, created_at, ticket_data
         FROM pos_visits WHERE appointment_id=ANY($1::bigint[]) AND voided_at IS NULL
         ORDER BY created_at DESC`,
        [recentAppointmentIds]
      )
      : {rows: []}
    const recentVisitByAppointment = new Map()
    for (const visit of recentVisits.rows) {
      if (!recentVisitByAppointment.has(String(visit.appointment_id))) {
        recentVisitByAppointment.set(String(visit.appointment_id), visit)
      }
    }

    const proximaResult = await clientesPool.query(
      `SELECT id, inicio, fin, status_cita
       FROM citas WHERE cliente_telefono = $1 AND status_cita = 'pendiente' AND inicio >= now()
       ORDER BY inicio ASC LIMIT 1`,
      [telefono]
    )

    const eventsResult = await clientesPool.query(
      `SELECT 'ban' AS tipo, id, cliente_telefono, accion AS reason_type, NULL AS cita_id, motivo,
              admin_user, created_at
       FROM ban_historial WHERE cliente_telefono = $1
       ORDER BY created_at DESC`,
      [telefono]
    )
    const appealsResult = await pool.query(
       `SELECT id, cita_id::text AS cita_id, cita_inicio, justificacion, status, created_at,
               report_sent_at, report_status, report_error,
              reviewed_at, reviewed_by, resolution
       FROM no_show_appeals WHERE cliente_telefono=$1
       ORDER BY created_at DESC LIMIT 20`,
      [telefono]
    )

    res.json({
      ...client,
      stats: statsResult.rows[0] || { total: 0, finalizadas: 0, canceladas: 0, inasistencias_citas: 0, pendientes: 0 },
      proxima_cita: proximaResult.rows[0] || null,
      citas_recientes: citasResult.rows.map((appointment) => {
        const visit = recentVisitByAppointment.get(String(appointment.id))
        return {
          ...appointment,
          visit_registered: Boolean(visit),
          ...(visit ? {
            visit_ticket_id: visit.ticket_id,
            visit_registered_by: visit.registered_by,
            visit_registered_at: visit.created_at,
            visit_ticket: visit.ticket_data,
          } : {}),
        }
      }),
      historial_eventos: eventsResult.rows,
      apelaciones_inasistencia: appealsResult.rows,
    })
  } catch (err) {
    console.error('GET /api/admin/clientes/:telefono error:', err.message)
    res.status(500).json({ error: 'No se pudo consultar el cliente' })
  }
})

// Ajuste manual del contador del cliente. No cambia el estado histórico de las citas;
// el motivo y los valores anterior/nuevo quedan registrados en admin_audit.
router.post('/clientes/:telefono/inasistencias', async (req, res) => {
  let client
  let notificationSyncPending=false
  try {
    const telefono=String(req.params.telefono || '').trim()
    const parsed=validateManualNoShowCount(req.body?.inasistencias)
    if(!parsed.ok)return res.status(400).json({error:parsed.error})
    const reason=validateManualNoShowReason(req.body?.motivo)
    if(!reason.ok)return res.status(400).json({error:reason.error})

    client=await clientesPool.connect()
    await client.query('BEGIN')
    const result=await client.query(
      `SELECT inasistencias, estado FROM usuarios_chatbot WHERE telefono=$1 FOR UPDATE`,[telefono])
    if(!result.rows.length){
      await client.query('ROLLBACK')
      return res.status(404).json({error:'Cliente no encontrado'})
    }
    const customer=result.rows[0]
    const previous=Number(customer.inasistencias || 0)
    const next=parsed.value
    if(previous===next){
      await client.query('ROLLBACK')
      return res.json({ok:true,changed:false,inasistencias:previous,estado:customer.estado,
        mensaje:'El contador ya tenía ese valor.'})
    }

    let lastBan={}
    if(customer.estado==='baneado' && next<NO_SHOWS_TO_BLOCK){
      const last=await client.query(
        `SELECT accion, admin_user FROM ban_historial WHERE cliente_telefono=$1
         ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,[telefono])
      lastBan=last.rows[0] || {}
    }
    const transition=manualNoShowBanTransition({estado:customer.estado,inasistencias:next,
      lastAction:lastBan.accion,lastAdminUser:lastBan.admin_user})
    // Use the same WhatsApp template as the Banear action for a newly applied ban.
    const banNotification=manualNoShowBanNotificationPayload({
      shouldBan:transition.shouldBan,telefono,motivo:reason.text,
    })
    // Avoid a second automatic-ban message from any pending no-show outbox row.
    const outboxBanRequired=next>=NO_SHOWS_TO_BLOCK && !transition.shouldBan
    let estado=customer.estado
    if(transition.shouldBan)estado='baneado'
    else if(transition.shouldUnban)estado='activo'

    await client.query(
      `UPDATE usuarios_chatbot SET inasistencias=$2, estado=$3, fecha_actualizacion=now()
       WHERE telefono=$1`,[telefono,next,estado])
    if(transition.shouldBan){
      await client.query(
        `INSERT INTO ban_historial (cliente_telefono, accion, motivo, admin_user)
         VALUES ($1,'ban',$2,'auto:inasistencia')`,
        [telefono,`Bloqueo automático después del ajuste manual de inasistencias (${previous} → ${next}).`])
    } else if(transition.shouldUnban){
      await client.query(
        `INSERT INTO ban_historial (cliente_telefono, accion, motivo, admin_user)
         VALUES ($1,'unban',$2,$3)`,
        [telefono,`Desbloqueo automático después del ajuste manual de inasistencias (${previous} → ${next}).`,req.adminRol])
    }
    await client.query(
      `INSERT INTO admin_audit (admin_user, accion, cliente_telefono, detalle)
       VALUES ($1,'ajustar_inasistencias',$2,$3::jsonb)`,
      [req.adminRol,telefono,JSON.stringify({antes:previous,despues:next,motivo:reason.text,
        banAplicado:transition.shouldBan,banRevertido:transition.shouldUnban})])
    await client.query('COMMIT')
    if(banNotification)sendNotify(banNotification)

    try {
      await pool.query(
        `UPDATE auto_inasistencia_notificaciones
         SET inasistencias=$2, ban_required=$3
         WHERE regexp_replace(telefono,'\\D','','g')=regexp_replace($1,'\\D','','g')
           AND cancelled_at IS NULL AND ban_sent_at IS NULL`,
        [telefono,next,outboxBanRequired])
    } catch(error) {
      notificationSyncPending=true
      console.error('Ajuste de inasistencias guardado; no se sincronizó la cola de notificaciones:',error.message)
    }
    return res.json({ok:true,changed:true,inasistencias:next,estado,banAplicado:transition.shouldBan,
      banRevertido:transition.shouldUnban,notificationSyncPending,mensaje:'Contador de inasistencias actualizado.'})
  } catch(error) {
    if(client)await client.query('ROLLBACK').catch(()=>{})
    console.error('POST /api/admin/clientes/:telefono/inasistencias error:',error.message)
    const connectionUnavailable=['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH','ENETUNREACH','53300']
      .includes(error.code)
    return res.status(connectionUnavailable?503:500).json({
      error:connectionUnavailable
        ?'No se pudo conectar a la base de datos. Inténtalo de nuevo.'
        :'No se pudo actualizar el contador de inasistencias.',
    })
  } finally {
    client?.release()
  }
})

// GET /api/admin/citas?fecha=YYYY-MM-DD&estado=&cliente=&page=&limit=
// La agenda por fecha permite todo el historial y limita únicamente el futuro a 7 días.
// Los filtros legacy conservan su comportamiento de citas activas.
router.get('/citas', async (req, res) => {
  try {
    const gerente = req.adminRol === 'gerente'
    const filtro = String(req.query.filtro || 'todas')
    const fecha = String(req.query.fecha || '').trim()
    const estado = String(req.query.estado || '').trim()
    const cliente = String(req.query.cliente || '').trim()
    const nombre = String(req.query.nombre || '').trim()
    const page = Math.max(1, parseInt(req.query.page, 10) || 1)
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30))
    const offset = (page - 1) * limit

    const conditions = [`c.status_cita NOT IN ('cancelada','cancelada_google')`]
    const params = []

    let gerenteFecha = ''
    if (gerente) {
      if (looksLikePhoneQuery(nombre) || looksLikePhoneQuery(cliente)) {
        return res.json({
          data: [],
          pagination: { page, limit, total: 0, totalPages: 1 },
        })
      }
      const range = agendaRange()
      if (fecha && (fecha < range.desde || fecha > range.hasta)) {
        return res.status(403).json({
          error_code: 'cita_fuera_de_agenda',
          error: 'El gerente solo puede consultar citas de hoy y los próximos 7 días.',
        })
      }
      gerenteFecha = fecha || range.desde
      params.push(gerenteFecha)
      conditions.push(`(c.inicio AT TIME ZONE 'America/Mexico_City')::date = $${params.length}::date`)
    } else if (fecha) {
      const todayResult = await clientesPool.query(
        `SELECT to_char(now() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS today`
      )
      const today = todayResult.rows[0]?.today
      if (!canQueryAppointmentDate(fecha, today)) {
        return res.status(400).json({ error: 'La fecha debe ser válida y no puede superar los próximos 7 días.' })
      }
      params.push(fecha)
      conditions.push(`(c.inicio AT TIME ZONE 'America/Mexico_City')::date = $${params.length}::date`)
    }

    if (!gerente && !fecha && filtro === 'hoy') {
      conditions.push(`(c.inicio AT TIME ZONE 'America/Mexico_City')::date =
        (now() AT TIME ZONE 'America/Mexico_City')::date`)
    } else if (!gerente && !fecha && filtro === 'pasadas') {
      conditions.push(`c.inicio >= CURRENT_DATE - INTERVAL '7 days' AND c.inicio < now()`)
    } else if (!gerente && !fecha) {
      // 'todas': ventana fija (7 días pasados + hoy inclusive), jamás futuras
      conditions.push(`c.inicio >= CURRENT_DATE - INTERVAL '7 days' AND c.inicio::date <= CURRENT_DATE`)
    }
    if (estado) {
      params.push(estado)
      conditions.push(`c.status_cita = $${params.length}`)
    }
    if (!gerente && cliente) {
      params.push(cliente)
      conditions.push(`c.cliente_telefono = $${params.length}`)
    }
    if (gerente && nombre) {
      params.push(`%${normalizeNameSearch(nombre)}%`)
      conditions.push(
        `translate(lower(COALESCE(u.nombre,'')), 'áéíóúüñ', 'aeiouun') LIKE $${params.length}`
      )
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

    const countResult = await clientesPool.query(
      `SELECT COUNT(*)::int AS total
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono = c.cliente_telefono
       ${where}`,
      params
    )

    params.push(limit, offset)
    const result = await clientesPool.query(
      `SELECT
         c.id, c.cliente_telefono, c.inicio, c.fin, c.status_cita, c.source, c.fecha_creacion,
         u.nombre AS cliente_nombre, u.estado AS cliente_estado
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono = c.cliente_telefono
       ${where}
       ORDER BY c.inicio ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    )

    const citaIds = result.rows.map((row) => Number(row.id)).filter(Number.isSafeInteger)
    const visits = citaIds.length
      ? await pool.query(
        `SELECT appointment_id::text AS appointment_id, ticket_id, registered_by,
                created_at, ticket_data
         FROM pos_visits
         WHERE appointment_id = ANY($1::bigint[]) AND voided_at IS NULL
         ORDER BY created_at DESC`,
        [citaIds]
      )
      : { rows: [] }
    const visitsByAppointment = new Map()
    for (const visit of visits.rows) {
      if (!visitsByAppointment.has(String(visit.appointment_id))) {
        visitsByAppointment.set(String(visit.appointment_id), visit)
      }
    }

    res.json({
      data: result.rows.map((row) => {
        const visit = visitsByAppointment.get(String(row.id))
        if (gerente) {
          return {
            id: Number(row.id),
            inicio: row.inicio,
            fin: row.fin,
            status_cita: row.status_cita,
            fecha_creacion: row.fecha_creacion,
            source: row.source,
            cliente_nombre: String(row.cliente_nombre || '').trim() || 'Cliente sin registro',
            visit_registered: Boolean(visit),
            ...((gerenteFecha || fecha) && visit ? {
              visit_ticket_id: visit.ticket_id,
              visit_registered_by: visit.registered_by,
              visit_registered_at: visit.created_at,
              visit_ticket: visit.ticket_data,
            } : {}),
          }
        }
        return {
          ...row,
          visit_registered: Boolean(visit),
          ...(fecha && visit ? {
            visit_ticket_id: visit.ticket_id,
            visit_registered_by: visit.registered_by,
            visit_registered_at: visit.created_at,
            visit_ticket: visit.ticket_data,
          } : {}),
        }
      }),
      pagination: {
        page,
        limit,
        total: countResult.rows[0]?.total ?? 0,
        totalPages: Math.max(1, Math.ceil((countResult.rows[0]?.total ?? 0) / limit)),
      },
    })
  } catch (err) {
    console.error('GET /api/admin/citas error:', err.message)
    res.status(500).json({ error: 'No se pudieron consultar las citas' })
  }
})

// Administrative attendance correction. Appointment counters, ticket state,
// notification outbox, and audit are updated without applying the 2-hour
// operational window. The two databases use separate pools, so the response
// explicitly reports the rare case where the POS commit succeeds but the
// appointment database cannot be committed.
router.post('/citas/:id/corregir-asistencia', async (req, res) => {
  const appointmentId = Number(req.params.id)
  if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0) {
    return res.status(400).json({error: 'ID de cita inválido.'})
  }
  const targetStatus = String(req.body?.status || '').trim()
  if (!canCorrectAttendanceForRole(req.adminRol, targetStatus)) {
    return res.status(403).json({error: 'Solo un administrador puede marcar una inasistencia. Pídeselo a un administrador.'})
  }
  const reasonResult = validateAttendanceCorrectionReason(req.body?.motivo)
  if (!reasonResult.ok) return res.status(400).json({error: reasonResult.error})
  const reason = reasonResult.text
  const ticketRequested = req.body?.ticket !== undefined && req.body?.ticket !== null
  const ticketInput = ticketRequested ? req.body.ticket : null
  if (ticketRequested && (!ticketInput || typeof ticketInput !== 'object' || Array.isArray(ticketInput))) {
    return res.status(400).json({error: 'Los datos del ticket no son válidos.'})
  }
  if (ticketRequested && targetStatus !== 'finalizada') {
    return res.status(400).json({error: 'Solo se pueden registrar servicios cuando la cita queda como asistida.'})
  }

  let citaClient = null
  let posClient = null
  let citaTransactionOpen = false
  let posTransactionOpen = false
  let posCommitted = false
  let noShowNotificationLockHeld = false
  let correctionResult = null
  try {
    citaClient = await clientesPool.connect()
    await citaClient.query('BEGIN')
    citaTransactionOpen = true
    const citaResult = await citaClient.query(
      `SELECT c.id, c.cliente_telefono, c.inicio, c.fin, c.status_cita,
              c.google_event_id, c.estado_recordatorio, u.nombre AS cliente_nombre
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono=c.cliente_telefono
       WHERE c.id=$1 FOR UPDATE OF c`,
      [appointmentId]
    )
    if (!citaResult.rows.length) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(404).json({error: 'No se encontró la cita.'})
    }
    const cita = citaResult.rows[0]
    if (req.adminRol === 'gerente' && !isManagerAppointmentVisible(cita)) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(403).json({
        error_code: 'cita_fuera_de_agenda',
        error: 'El gerente solo puede consultar citas de hoy y los próximos 7 días.',
      })
    }
    const customerResult = await citaClient.query(
      `SELECT inasistencias, total_citas, ultima_visita, estado
       FROM usuarios_chatbot WHERE telefono=$1 FOR UPDATE`,
      [cita.cliente_telefono]
    )
    if (!customerResult.rows.length) {
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.status(404).json({error: 'No se encontró el cliente asociado a la cita.'})
    }
    const customerBefore = customerResult.rows[0]

    posClient = await pool.connect()
    await posClient.query('BEGIN')
    posTransactionOpen = true
    // Hold a session lock across both database commits so the outbox sender
    // cannot observe the POS update before the appointment status is committed.
    await posClient.query('SELECT pg_advisory_lock(720124, 2)')
    noShowNotificationLockHeld = true
    const stateResult = await posClient.query('SELECT data FROM pos_state WHERE id=1 FOR UPDATE')
    const state = stateResult.rows[0]?.data || {}
    const visitsResult = await posClient.query(
      `SELECT id, ticket_id, registered_by, ticket_data, created_at, voided_at
       FROM pos_visits WHERE appointment_id=$1 ORDER BY created_at DESC FOR UPDATE`,
      [appointmentId]
    )
    const activeVisit = visitsResult.rows.find((visit) => !visit.voided_at) || null
    let stateTicket = null
    for (const record of Object.values(state)) {
      const found = (Array.isArray(record?.tickets) ? record.tickets : [])
        .find((ticket) => String(ticket.appointmentId || '') === String(appointmentId))
      if (found) {
        stateTicket = found
        break
      }
    }
    const hasActiveVisit = Boolean(activeVisit || stateTicket)
    const plan = planAttendanceCorrection({
      currentStatus: cita.status_cita,
      targetStatus,
      hasActiveVisit,
      ticketRequested,
      appointmentStart: cita.inicio,
    })
    if (!plan.allowed) {
      await posClient.query('ROLLBACK')
      posTransactionOpen = false
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      const messages = {
        invalid_current_status: 'La cita está cancelada o tiene un estado que no se puede corregir.',
        invalid_target_status: 'El estado destino debe ser Asistida o Inasistencia.',
        invalid_appointment_start: 'La fecha de la cita no es válida.',
        appointment_in_future: 'No se puede corregir la asistencia de una cita futura.',
        ticket_not_allowed_for_no_show: 'No se puede adjuntar un ticket si la cita queda como inasistencia.',
        visit_already_registered: 'La cita ya tiene un ticket activo; edítalo desde el detalle en lugar de registrar otro.',
      }
      return res.status(409).json({error: messages[plan.reason] || 'No se pudo planear la corrección.'})
    }
    if (!plan.changed) {
      await posClient.query('ROLLBACK')
      posTransactionOpen = false
      await citaClient.query('ROLLBACK')
      citaTransactionOpen = false
      return res.json({
        ok: true, changed: false, status_cita: cita.status_cita,
        inasistencias: Number(customerBefore.inasistencias || 0),
        mensaje: 'La cita ya tiene el estado solicitado; no se modificaron contadores.',
      })
    }

    const date = dateKeyMexico(cita.inicio)
    const applyBarberSelectionToDay = req.body?.applyBarberSelectionToDay === true
    let visitTicket = null
    let participantResult = null
    if (ticketRequested) {
      const ticketId = String(ticketInput.id || '').trim()
      if (!ticketId || ticketId.length > 100) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(400).json({error: 'El ID del ticket no es válido.'})
      }
      if (ticketInput.date && String(ticketInput.date) !== date) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(409).json({error: 'La fecha del ticket debe coincidir con la cita.'})
      }
      const duplicateVisit = await posClient.query(
        `SELECT 1 FROM pos_visits WHERE ticket_id=$1 LIMIT 1`, [ticketId]
      )
      if (duplicateVisit.rows.length || findTicketInState(state, ticketId)) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(409).json({error: 'Ese ID de ticket ya fue utilizado.'})
      }
      const items = Array.isArray(ticketInput.items) ? ticketInput.items : []
      const products = Array.isArray(ticketInput.products) ? ticketInput.products : []
      const tip = Number(ticketInput.tip || 0)
      if (!Number.isFinite(tip) || tip < 0 || items.some((item) => !item
          || typeof item.serviceId !== 'string'
          || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0
          || getServicePrice(item.serviceId, date) <= 0)
          || products.some((product) => !product || typeof product !== 'object'
            || !Number.isFinite(Number(product.amount)) || Number(product.amount) < 0
            || product.quantity !== undefined
              && (!Number.isInteger(Number(product.quantity)) || Number(product.quantity) < 0))) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(400).json({error: 'Los servicios, productos o la propina no son válidos.'})
      }
      if (!items.length && !products.some((product) => Number(product.amount) > 0) && tip <= 0) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(400).json({error: 'El ticket debe conservar al menos un servicio, producto o propina.'})
      }
      const normalizedItems = items.map((item) => ({
        serviceId: item.serviceId, quantity: Number(item.quantity),
      }))
      const normalizedProducts = products.map((product) => ({
        ...product, amount: Number(product.amount),
      }))
      const totals = calculateTicketAmounts(normalizedItems, normalizedProducts, tip, date)
      participantResult = normalizeTicketParticipants(
        ticketInput.participatingBarbers, date, normalizedItems.length > 0
      )
      if (participantResult.error) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(400).json({error: participantResult.error})
      }
      if (applyBarberSelectionToDay && !normalizedItems.length) {
        await posClient.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(400).json({error: 'Selecciona servicios antes de aplicar barberos al resto del día.'})
      }
      visitTicket = {
        ...ticketInput,
        id: ticketId,
        date,
        timestamp: String(ticketInput.timestamp || new Date().toISOString()),
        registeredBy: req.adminRol,
        registeredAt: new Date().toISOString(),
        items: normalizedItems,
        participatingBarbers: participantResult.barbers,
        products: normalizedProducts,
        tip: totals.tip,
        subtotal: totals.subtotal,
        total: totals.total,
        appointmentId,
        appointmentStart: new Date(cita.inicio).toISOString(),
        clientPhone: cita.cliente_telefono,
        clientName: cita.cliente_nombre || '',
      }
      delete visitTicket.barberId
      delete visitTicket.barberAssignmentHidden
    }

    let ticketVoidedId = null
    let visitId = null
    if (plan.voidVisit) {
      const ticketToVoid = activeVisit?.ticket_data || stateTicket
      ticketVoidedId = String(activeVisit?.ticket_id || ticketToVoid?.id || '').trim() || null
      if (ticketVoidedId) {
        const nextState = removeTicketsByIdFromPosState(state, new Set([ticketVoidedId]))
        for (const [recordDate, record] of Object.entries(nextState)) {
          const previousRecord = state[recordDate]
          if (!previousRecord?.isClosed || previousRecord.closingCash === undefined
              || !(previousRecord.tickets || []).some((ticket) => String(ticket.id) === ticketVoidedId)) continue
          const total = (record.tickets || []).reduce((sum, ticket) => (
            sum + calculateTicketAmounts(ticket.items || [], ticket.products || [], ticket.tip || 0, recordDate).total
          ), 0)
          record.discrepancy = Number(previousRecord.closingCash) - total
        }
        await posClient.query(
          `UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1`,
          [JSON.stringify(nextState)]
        )
        if (activeVisit) {
          const voided = await posClient.query(
            `UPDATE pos_visits
             SET voided_at=now(), voided_by=$2, void_reason=$3
             WHERE id=$1 AND voided_at IS NULL RETURNING id`,
            [activeVisit.id, req.adminRol,
              `Corrección administrativa de asistencia: ${reason}`.slice(0, 300)]
          )
          if (!voided.rows.length) throw new Error('El ticket cambió mientras se corregía la asistencia.')
        }
      }
    }

    if (plan.registerVisit && visitTicket) {
      const previousRecord = state[date] && typeof state[date] === 'object'
        ? state[date] : {date, tickets: [], expenses: [], isClosed: false}
      const nextRecord = appendTicketToDailyRecord(
        previousRecord, date, visitTicket, applyBarberSelectionToDay
      )
      if (nextRecord.isClosed && nextRecord.closingCash !== undefined) {
        const total = nextRecord.tickets.reduce((sum, ticket) => (
          sum + calculateTicketAmounts(ticket.items || [], ticket.products || [], ticket.tip || 0, date).total
        ), 0)
        nextRecord.discrepancy = Number(nextRecord.closingCash) - total
      }
      const nextState = {...state, [date]: nextRecord}
      await posClient.query(
        `UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1`,
        [JSON.stringify(nextState)]
      )
      const visit = await posClient.query(
        `INSERT INTO pos_visits
           (ticket_id, appointment_id, visit_date, client_phone, client_name, ticket_data, registered_by)
         VALUES ($1, $2, $3::date, $4, $5, $6::jsonb, $7)
         RETURNING id`,
        [visitTicket.id, appointmentId, date, visitTicket.clientPhone, visitTicket.clientName,
          JSON.stringify(visitTicket), req.adminRol]
      )
      visitId = Number(visit.rows[0].id)
    }

    if (plan.statusChanged) {
      const reminderState = targetStatus === 'finalizada' && cita.status_cita === 'inasistencia'
        && cita.google_event_id
        ? 'inasistencia_color_clear_pending' : 'apagado'
      const updated = await citaClient.query(
        `UPDATE citas SET status_cita=$2, estado_recordatorio=$3
         WHERE id=$1 AND status_cita=$4 RETURNING id`,
        [appointmentId, targetStatus, reminderState, cita.status_cita]
      )
      if (!updated.rows.length) throw new Error('La cita cambió mientras se guardaba la corrección.')
    } else if (targetStatus === 'inasistencia' && cita.estado_recordatorio !== 'inasistencia_pintado') {
      await citaClient.query(
        `UPDATE citas SET estado_recordatorio='apagado' WHERE id=$1 AND status_cita='inasistencia'`,
        [appointmentId]
      )
    }

    const countCorrection = plan.statusChanged ? calculateAttendanceCorrectionCounts({
      currentStatus: cita.status_cita,
      targetStatus,
      inasistencias: customerBefore.inasistencias,
      totalCitas: customerBefore.total_citas,
    }) : {managedByTrigger: true}
    if (plan.statusChanged && !countCorrection.managedByTrigger) {
      const countUpdate = targetStatus === 'finalizada'
        ? `UPDATE usuarios_chatbot
           SET inasistencias=$2, total_citas=$3,
               ultima_visita=GREATEST(COALESCE(ultima_visita,$4::timestamptz),$4::timestamptz),
               fecha_actualizacion=now()
           WHERE telefono=$1`
        : `UPDATE usuarios_chatbot
           SET inasistencias=$2, total_citas=$3, fecha_actualizacion=now()
           WHERE telefono=$1`
      await citaClient.query(countUpdate, [
        cita.cliente_telefono, countCorrection.inasistencias, countCorrection.totalCitas, cita.inicio,
      ])
    }

    let customerAfterResult = await citaClient.query(
      `SELECT inasistencias, total_citas, estado
       FROM usuarios_chatbot WHERE telefono=$1 FOR UPDATE`,
      [cita.cliente_telefono]
    )
    let customerAfter = customerAfterResult.rows[0]
    let automaticBanApplied = false
    let automaticBanReversed = false
    let apologyStatus = 'not_required'
    if (plan.statusChanged && targetStatus === 'inasistencia'
        && shouldAutoBanForNoShows({
          inasistencias: customerAfter.inasistencias, estado: customerAfter.estado,
        })) {
      await citaClient.query(
        `UPDATE usuarios_chatbot SET estado='baneado', fecha_actualizacion=now() WHERE telefono=$1`,
        [cita.cliente_telefono]
      )
      await citaClient.query(
        `INSERT INTO ban_historial (cliente_telefono,accion,motivo,admin_user)
         VALUES ($1,'ban',$2,'auto:inasistencia')`,
        [cita.cliente_telefono, 'Bloqueo automático al alcanzar dos inasistencias tras una corrección administrativa.']
      )
      automaticBanApplied = true
    } else if (plan.statusChanged && targetStatus === 'finalizada'
        && cita.status_cita === 'inasistencia' && customerAfter.estado === 'baneado') {
      const lastBan = await citaClient.query(
        `SELECT accion, admin_user FROM ban_historial
         WHERE cliente_telefono=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE`,
        [cita.cliente_telefono]
      )
      if (shouldReverseAutomaticBan({
        wasBanned: true,
        inasistencias: customerAfter.inasistencias,
        lastAction: lastBan.rows[0]?.accion,
        lastAdminUser: lastBan.rows[0]?.admin_user,
      })) {
        await citaClient.query(
          `UPDATE usuarios_chatbot SET estado='activo', fecha_actualizacion=now() WHERE telefono=$1`,
          [cita.cliente_telefono]
        )
        await citaClient.query(
          `INSERT INTO ban_historial (cliente_telefono,accion,motivo,admin_user)
           VALUES ($1,'unban',$2,$3)`,
          [cita.cliente_telefono, `Desbloqueo automático por corregir una inasistencia. Motivo: ${reason}`, req.adminRol]
        )
        automaticBanReversed = true
      }
    }
    customerAfterResult = await citaClient.query(
      `SELECT inasistencias, total_citas, estado
       FROM usuarios_chatbot WHERE telefono=$1`,
      [cita.cliente_telefono]
    )
    customerAfter = customerAfterResult.rows[0]

    if (plan.statusChanged && targetStatus === 'inasistencia') {
      await posClient.query(
        `UPDATE auto_inasistencia_notificaciones
         SET inasistencias=$2, ban_required=FALSE
         WHERE regexp_replace(telefono,'\\D','','g')=regexp_replace($1,'\\D','','g')
           AND cancelled_at IS NULL AND ban_sent_at IS NULL AND cita_id<>$3`,
        [cita.cliente_telefono, Number(customerAfter.inasistencias || 0), appointmentId]
      )
      const motivoAuto = `Inasistencia a cita del ${formatDateMexico(cita.inicio)}.`
      await posClient.query(
        `INSERT INTO auto_inasistencia_notificaciones
           (cita_id,telefono,inicio,fin,motivo,ban_required,inasistencias,no_show_policy_version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,2)
         ON CONFLICT (cita_id) DO UPDATE SET
           telefono=EXCLUDED.telefono, inicio=EXCLUDED.inicio, fin=EXCLUDED.fin,
           motivo=EXCLUDED.motivo,
           ban_required=CASE
             WHEN auto_inasistencia_notificaciones.ban_sent_at IS NULL THEN EXCLUDED.ban_required
             ELSE FALSE END,
           inasistencias=EXCLUDED.inasistencias, no_show_policy_version=2,
           cancelled_at=NULL, cancelled_by=NULL, cancellation_reason=NULL, last_error=NULL`,
        [appointmentId, cita.cliente_telefono, cita.inicio, cita.fin, motivoAuto,
          automaticBanApplied, Number(customerAfter.inasistencias || 0)]
      )
    } else if (plan.statusChanged && targetStatus === 'finalizada') {
      await posClient.query(
        `UPDATE auto_inasistencia_notificaciones
         SET inasistencias=$2, ban_required=FALSE
         WHERE regexp_replace(telefono,'\\D','','g')=regexp_replace($1,'\\D','','g')
           AND cancelled_at IS NULL AND ban_sent_at IS NULL`,
        [cita.cliente_telefono, Number(customerAfter.inasistencias || 0)]
      )
      await posClient.query(
        `UPDATE auto_inasistencia_notificaciones
         SET cancelled_at=COALESCE(cancelled_at,now()),
             cancelled_by=COALESCE(cancelled_by,$2),
             cancellation_reason=$3,
             correction_at=now(), correction_by=$2,
             correction_ticket_id=COALESCE($4,correction_ticket_id),
             apology_status=CASE WHEN inasistencia_sent_at IS NOT NULL
               THEN 'pending_template' ELSE 'not_required' END,
             apology_last_error=NULL
         WHERE cita_id=$1`,
        [appointmentId, req.adminRol, reason,
          visitTicket?.id || activeVisit?.ticket_id || null]
      )
      const apologyResult = await posClient.query(
        `SELECT apology_status FROM auto_inasistencia_notificaciones WHERE cita_id=$1`,
        [appointmentId]
      )
      apologyStatus = apologyResult.rows[0]?.apology_status || 'not_required'
    }

    const auditDetail = {
      estadoAnterior: cita.status_cita,
      estadoNuevo: targetStatus,
      motivo: reason,
      corregidoPor: req.adminRol,
      inasistenciasAntes: Number(customerBefore.inasistencias || 0),
      inasistenciasDespues: Number(customerAfter.inasistencias || 0),
      totalCitasAntes: Number(customerBefore.total_citas || 0),
      totalCitasDespues: Number(customerAfter.total_citas || 0),
      bloqueoAutomaticoAplicado: automaticBanApplied,
      bloqueoAutomaticoRevertido: automaticBanReversed,
      ticketAnulado: ticketVoidedId,
      ticketRegistrado: visitTicket?.id || null,
    }
    const auditResult = await citaClient.query(
      `INSERT INTO admin_audit (admin_user,accion,cliente_telefono,cita_id,detalle)
       VALUES ($1,'corregir_asistencia',$2,$3,$4::jsonb)
       RETURNING created_at`,
      [req.adminRol, cita.cliente_telefono, appointmentId, JSON.stringify(auditDetail)]
    )
    correctionResult = {
      ok: true,
      changed: true,
      status_cita: targetStatus,
      inasistencias: Number(customerAfter.inasistencias || 0),
      estado_cliente: customerAfter.estado,
      ticketVoidedId,
      visitId,
      ...(visitTicket ? {ticket: visitTicket} : {}),
      ...(participantResult && applyBarberSelectionToDay
        ? {barberSelectionDefault: participantResult.barbers} : {}),
      automaticBanApplied,
      automaticBanReversed,
      correctedAt: auditResult.rows[0]?.created_at
        ? new Date(auditResult.rows[0].created_at).toISOString() : new Date().toISOString(),
      notificationQueued: plan.statusChanged && targetStatus === 'inasistencia',
      ...(plan.statusChanged && targetStatus === 'finalizada' ? {apologyStatus} : {}),
      mensaje: targetStatus === 'inasistencia'
        ? 'Asistencia corregida a inasistencia; el ticket se anuló si existía y Calendar/notificación se sincronizarán desde sus colas.'
        : 'Asistencia corregida. La inasistencia se retiró del conteo y el ticket se registró si fue proporcionado.',
    }

    // The ticket/cash transaction is committed first, matching existing visit
    // registration. Both transactions remain locked until each commit.
    await posClient.query('COMMIT')
    posTransactionOpen = false
    posCommitted = true
    await citaClient.query('COMMIT')
    citaTransactionOpen = false
    if (noShowNotificationLockHeld) {
      await posClient.query('SELECT pg_advisory_unlock(720124, 2)')
      noShowNotificationLockHeld = false
    }

    if (plan.changed) {
      void flushNoShowCalendarColorQueue()
      if (plan.statusChanged && targetStatus === 'inasistencia') void flushNoShowNotificationQueue()
    }
    return res.json(correctionResult)
  } catch (error) {
    if (posTransactionOpen) await posClient.query('ROLLBACK').catch(() => {})
    if (citaTransactionOpen) await citaClient.query('ROLLBACK').catch(() => {})
    if (posCommitted) {
      console.error('POST /api/admin/citas/:id/corregir-asistencia: POS guardado; estado de cita pendiente:', error.message)
      return res.status(202).json({
        ...(correctionResult || {ok: true, changed: true}),
        statusSyncPending: true,
        mensaje: 'La caja se actualizó, pero no se confirmó el cambio de asistencia. Vuelve a consultar y reintenta la corrección si el estado no cambió.',
      })
    }
    console.error('POST /api/admin/citas/:id/corregir-asistencia error:', error.message)
    return res.status(500).json({error: 'No se pudo corregir la asistencia. No se confirmó la operación.'})
  } finally {
    if (noShowNotificationLockHeld) {
      await posClient.query('SELECT pg_advisory_unlock(720124, 2)').catch(() => {})
    }
    posClient?.release()
    citaClient?.release()
  }
})

router.post('/visitas', async (req, res) => {
  const input = req.body?.ticket
  const date = String(req.body?.date || input?.date || '').trim()
  const ticketId = String(input?.id || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(new Date(`${date}T00:00:00Z`).getTime()) ||
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    return res.status(400).json({ error: 'La fecha de la visita no es válida.' })
  }
  if (!input || typeof input !== 'object' || !ticketId || ticketId.length > 100) {
    return res.status(400).json({ error: 'El ticket de la visita no es válido.' })
  }

  const items = Array.isArray(input.items) ? input.items : []
  const products = Array.isArray(input.products) ? input.products : []
  const tip = Number(input.tip || 0)
  if (!Number.isFinite(tip) || tip < 0) return res.status(400).json({ error: 'La propina no es válida.' })
  if (items.some((item) => !item || typeof item.serviceId !== 'string' ||
      !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0 || getServicePrice(item.serviceId, date) <= 0)) {
    return res.status(400).json({ error: 'Los servicios del ticket no son válidos.' })
  }
  if (products.some((product) => !product || !Number.isFinite(Number(product.amount)) || Number(product.amount) < 0
      || product.quantity !== undefined && (!Number.isInteger(Number(product.quantity)) || Number(product.quantity) < 0))) {
    return res.status(400).json({ error: 'Los productos del ticket no son válidos.' })
  }
  if (!items.length && !products.some((product) => Number(product.amount) > 0) && tip <= 0) {
    return res.status(400).json({ error: 'El ticket debe conservar al menos un servicio, producto o propina.' })
  }
  const itemsNormalized = items.map((item) => ({ serviceId: item.serviceId, quantity: Number(item.quantity) }))
  const productsNormalized = products.map((product) => ({ ...product, amount: Number(product.amount) }))
  const totals = calculateTicketAmounts(itemsNormalized, productsNormalized, tip, date)
  const participantResult = normalizeTicketParticipants(
    input.participatingBarbers, date, itemsNormalized.length > 0
  )
  if (participantResult.error) return res.status(400).json({ error: participantResult.error })
  const applyBarberSelectionToDay = req.body?.applyBarberSelectionToDay === true
  if (applyBarberSelectionToDay && !itemsNormalized.length) {
    return res.status(400).json({ error: 'Selecciona servicios antes de aplicar barberos al resto del día.' })
  }

  const rawAppointmentId = req.body?.appointmentId ?? input.appointmentId
  const appointmentId = rawAppointmentId === undefined || rawAppointmentId === null || rawAppointmentId === ''
    ? null : Number(rawAppointmentId)
  if (appointmentId !== null && (!Number.isSafeInteger(appointmentId) || appointmentId <= 0)) {
    return res.status(400).json({ error: 'La cita asociada a la visita no es válida.' })
  }

  let citaClient = null
  let citaTransactionOpen = false
  let posClient = null
  let posTransactionOpen = false
  let visitCommitted = false
  let visitTicket = null
  let correctionReasonForVisit = ''
  let noShowNotificationLockHeld = false
  try {
    let cita = null
    if (appointmentId !== null) {
      citaClient = await clientesPool.connect()
      await citaClient.query('BEGIN')
      citaTransactionOpen = true
      const citaResult = await citaClient.query(
        `SELECT c.id, c.cliente_telefono, c.inicio, c.status_cita,
                u.nombre AS cliente_nombre
         FROM citas c
         LEFT JOIN usuarios_chatbot u ON u.telefono=c.cliente_telefono
         WHERE c.id=$1 FOR UPDATE OF c`,
        [appointmentId]
      )
      if (!citaResult.rows.length) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.status(404).json({ error: 'No se encontró la cita.' })
      }
      cita = citaResult.rows[0]
      if (req.adminRol === 'gerente' && cita.status_cita === 'inasistencia') {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.status(403).json({
          error: 'Solo un administrador puede corregir una inasistencia. Pídeselo a un administrador.',
        })
      }

      const existingVisit = await pool.query(
        `SELECT id, ticket_data, registered_by, created_at FROM pos_visits
         WHERE appointment_id=$1 AND voided_at IS NULL LIMIT 1`,
        [appointmentId]
      )
      if (existingVisit.rows.length) {
        if (cita.status_cita === 'inasistencia') {
          const correctionReason = validateAttendanceCorrectionReason(
            req.body?.correctionReason ?? req.body?.motivo
          )
          if (!correctionReason.ok) {
            await citaClient.query('ROLLBACK')
            citaTransactionOpen = false
            return res.status(400).json({error: correctionReason.error})
          }
          await citaClient.query(
            `SELECT telefono FROM usuarios_chatbot WHERE telefono=$1 FOR UPDATE`,
            [cita.cliente_telefono]
          )
          posClient = await pool.connect()
          await posClient.query('SELECT pg_advisory_lock(720124, 2)')
          noShowNotificationLockHeld = true
          await correctNoShowAppointmentInTransaction(
            citaClient, cita, req.adminRol,
            existingVisit.rows[0].ticket_data?.id || ticketId, correctionReason.text
          )
          await citaClient.query('COMMIT')
          citaTransactionOpen = false
          await pool.query(
            `UPDATE auto_inasistencia_notificaciones
             SET cancelled_at=COALESCE(cancelled_at,now()), cancelled_by=COALESCE(cancelled_by,$2),
                 cancellation_reason=$3,
                 correction_at=COALESCE(correction_at,now()), correction_by=COALESCE(correction_by,$2),
                 correction_ticket_id=COALESCE(correction_ticket_id,$4),
                 apology_status=CASE WHEN inasistencia_sent_at IS NOT NULL OR apology_status='pending_template'
                   THEN 'pending_template' ELSE 'not_required' END,
                 apology_last_error=NULL
             WHERE cita_id=$1`,
            [appointmentId, req.adminRol, 'La visita quedó registrada y se corrigió la inasistencia.',
              String(existingVisit.rows[0].ticket_data?.id || ticketId)]
          ).catch((error) => console.error('No se pudo cerrar la notificación de inasistencia corregida:', error.message))
        } else if (cita.status_cita === 'pendiente') {
          await citaClient.query(
            `UPDATE citas SET status_cita='finalizada', estado_recordatorio='apagado' WHERE id=$1`,
            [appointmentId]
          )
          await citaClient.query('COMMIT')
          citaTransactionOpen = false
        } else {
          await citaClient.query('ROLLBACK')
          citaTransactionOpen = false
        }
        if (applyBarberSelectionToDay) {
          await pool.query(
            `UPDATE pos_state
             SET data=jsonb_set(
                   COALESCE(data,'{}'::jsonb),
                   ARRAY[$1::text],
                   COALESCE(data -> $1::text,'{}'::jsonb)
                     || jsonb_build_object('barberSelectionDefault',$2::jsonb),
                   true),
                 updated_at=now()
             WHERE id=1`,
            [date, JSON.stringify(participantResult.barbers)]
          )
        }
        return res.json({
          ok: true, alreadyRegistered: true,
          visitId: Number(existingVisit.rows[0].id),
          ...(applyBarberSelectionToDay ? {barberSelectionDefault: participantResult.barbers} : {}),
          ticket: {
            ...existingVisit.rows[0].ticket_data,
            registeredBy: existingVisit.rows[0].registered_by,
            registeredAt: new Date(existingVisit.rows[0].created_at).toISOString(),
          },
        })
      }
      const correctingNoShow = canCorrectNoShowForRole(req.adminRol, cita.status_cita)
      if (correctingNoShow) {
        const validatedReason = validateAttendanceCorrectionReason(
          req.body?.correctionReason ?? req.body?.motivo
        )
        if (!validatedReason.ok) {
          await citaClient.query('ROLLBACK')
          citaTransactionOpen = false
          return res.status(400).json({error: validatedReason.error})
        }
        correctionReasonForVisit = validatedReason.text
        await citaClient.query(
          `SELECT telefono FROM usuarios_chatbot WHERE telefono=$1 FOR UPDATE`,
          [cita.cliente_telefono]
        )
      }
      if (!['pendiente', 'finalizada'].includes(cita.status_cita) && !correctingNoShow) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.status(409).json({ error: 'No se puede registrar una visita desde el estado actual de esta cita.' })
      }
      if (dateKeyMexico(cita.inicio) !== date) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.status(409).json({ error: 'La fecha del ticket debe coincidir con la cita.' })
      }
      if (!correctingNoShow && !isAttendanceCorrectionOpen(cita.inicio)) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
        return res.status(409).json({ error: 'La ventana para registrar la visita cerró dos horas después de la cita.' })
      }
    }

    const registeredAt = new Date().toISOString()
    visitTicket = {
      ...input,
      id: ticketId,
      date,
      timestamp: String(input.timestamp || new Date().toISOString()),
      registeredBy: req.adminRol,
      registeredAt,
      items: itemsNormalized,
      participatingBarbers: participantResult.barbers,
      products: productsNormalized,
      tip: totals.tip,
      subtotal: totals.subtotal,
      total: totals.total,
      ...(appointmentId !== null ? {
        appointmentId,
        appointmentStart: new Date(cita.inicio).toISOString(),
        clientPhone: cita.cliente_telefono,
        clientName: cita.cliente_nombre || '',
      } : {}),
    }
    delete visitTicket.barberId
    delete visitTicket.barberAssignmentHidden

    posClient = await pool.connect()
    await posClient.query('BEGIN')
    posTransactionOpen = true
    if (cita && canCorrectNoShowForRole(req.adminRol, cita.status_cita)) {
      await posClient.query('SELECT pg_advisory_lock(720124, 2)')
      noShowNotificationLockHeld = true
    }
    const stateResult = await posClient.query('SELECT data FROM pos_state WHERE id=1 FOR UPDATE')
    const state = stateResult.rows[0]?.data || {}
    const previousRecord = state[date] && typeof state[date] === 'object'
      ? state[date]
      : { date, tickets: [], expenses: [], isClosed: false }
    const correctingNoShow = cita
      ? canCorrectNoShowForRole(req.adminRol, cita.status_cita)
      : false
    if (previousRecord.isClosed && !correctingNoShow) {
      await posClient.query('ROLLBACK')
      posTransactionOpen = false
      if (citaTransactionOpen) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
      }
      return res.status(409).json({ error: 'La caja de ese día está cerrada.' })
    }
    const previousTickets = Array.isArray(previousRecord.tickets) ? previousRecord.tickets : []
    if (previousTickets.some((ticket) => String(ticket.id) === ticketId ||
        appointmentId !== null && Number(ticket.appointmentId) === appointmentId)) {
      await posClient.query('ROLLBACK')
      posTransactionOpen = false
      if (citaTransactionOpen) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
      }
      return res.status(409).json({ error: 'Este ticket o cita ya se registró como visita.' })
    }
    const duplicate = await posClient.query(
      `SELECT id FROM pos_visits
       WHERE voided_at IS NULL
         AND (ticket_id=$1 OR ($2::bigint IS NOT NULL AND appointment_id=$2::bigint))
       LIMIT 1`,
      [ticketId, appointmentId]
    )
    if (duplicate.rows.length) {
      await posClient.query('ROLLBACK')
      posTransactionOpen = false
      if (citaTransactionOpen) {
        await citaClient.query('ROLLBACK')
        citaTransactionOpen = false
      }
      return res.status(409).json({ error: 'Este ticket ya se registró como visita.' })
    }

    const nextRecord = appendTicketToDailyRecord(
      previousRecord, date, visitTicket, applyBarberSelectionToDay
    )
    if (nextRecord.isClosed && nextRecord.closingCash !== undefined) {
      const total = nextRecord.tickets.reduce((sum, ticket) => (
        sum + calculateTicketAmounts(ticket.items || [], ticket.products || [], ticket.tip || 0, date).total
      ), 0)
      nextRecord.discrepancy = Number(nextRecord.closingCash) - total
    }
    const nextState = { ...state, [date]: nextRecord }
    await posClient.query(
      `UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1`,
      [JSON.stringify(nextState)]
    )
    const visit = await posClient.query(
      `INSERT INTO pos_visits
         (ticket_id, appointment_id, visit_date, client_phone, client_name, ticket_data, registered_by)
       VALUES ($1, $2, $3::date, $4, $5, $6::jsonb, $7)
       RETURNING id`,
      [ticketId, appointmentId, date, visitTicket.clientPhone || null, visitTicket.clientName || null,
        JSON.stringify(visitTicket), req.adminRol]
    )
    if (cita?.status_cita === 'pendiente') {
      const updated = await citaClient.query(
        `UPDATE citas SET status_cita='finalizada', estado_recordatorio='apagado'
         WHERE id=$1 AND status_cita='pendiente' RETURNING id`,
        [appointmentId]
      )
      if (!updated.rows.length) throw new Error('No se pudo finalizar la cita asociada.')
    } else if (correctingNoShow) {
      await correctNoShowAppointmentInTransaction(
        citaClient, cita, req.adminRol, ticketId, correctionReasonForVisit
      )
      await posClient.query(
        `UPDATE auto_inasistencia_notificaciones
         SET cancelled_at=COALESCE(cancelled_at,now()), cancelled_by=COALESCE(cancelled_by,$2),
             cancellation_reason=$3,
             correction_at=COALESCE(correction_at,now()), correction_by=COALESCE(correction_by,$2),
             correction_ticket_id=COALESCE(correction_ticket_id,$4),
             apology_status=CASE WHEN inasistencia_sent_at IS NOT NULL OR apology_status='pending_template'
               THEN 'pending_template' ELSE 'not_required' END,
             apology_last_error=NULL
         WHERE cita_id=$1`,
         [appointmentId, req.adminRol, `Visita ${ticketId} registrada y no-show corregido. Motivo: ${correctionReasonForVisit}`, ticketId]
      )
    }
    await posClient.query('COMMIT')
    posTransactionOpen = false
    visitCommitted = true
    if (citaTransactionOpen) {
      await citaClient.query('COMMIT')
      citaTransactionOpen = false
    }
    return res.status(201).json({
      ok: true, alreadyRegistered: false, visitId: Number(visit.rows[0].id), ticket: visitTicket,
      ...(applyBarberSelectionToDay ? {barberSelectionDefault: participantResult.barbers} : {}),
    })
  } catch (err) {
    if (posTransactionOpen) await posClient.query('ROLLBACK').catch(() => {})
    if (citaTransactionOpen) await citaClient.query('ROLLBACK').catch(() => {})
    if (visitCommitted) {
      console.error('POST /api/admin/visitas status-sync error:', err.message)
      return res.status(202).json({ ok: true, statusSyncPending: true, ticket: visitTicket })
    }
    console.error('POST /api/admin/visitas error:', err.message)
    return res.status(500).json({ error: 'No se pudo registrar la visita.' })
  } finally {
    if (noShowNotificationLockHeld) {
      await posClient.query('SELECT pg_advisory_unlock(720124, 2)').catch(() => {})
    }
    posClient?.release()
    citaClient?.release()
  }
})

router.put('/visitas/:ticketId', async (req, res) => {
  const ticketId = String(req.params.ticketId || '').trim()
  const input = req.body?.ticket
  if (!ticketId || ticketId.length > 100 || !input || typeof input !== 'object') {
    return res.status(400).json({ error: 'El ticket de la visita no es válido.' })
  }
  const items = Array.isArray(input.items) ? input.items : []
  const products = Array.isArray(input.products) ? input.products : []
  const tip = Number(input.tip || 0)
  if (!Number.isFinite(tip) || tip < 0 || products.some((item) => !item || typeof item !== 'object'
      || !Number.isFinite(Number(item.amount)) || Number(item.amount) < 0
      || item.quantity !== undefined && (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 0))) {
    return res.status(400).json({ error: 'Los servicios, productos o la propina no son válidos.' })
  }
  if (!items.length && !products.some((item) => Number(item.amount) > 0) && tip <= 0) {
    return res.status(400).json({ error: 'El ticket debe conservar al menos un servicio, producto o propina.' })
  }
  let citaClient = null
  let citaTransactionOpen = false
  const client = await pool.connect()
  let posTransactionOpen = false
  let appointmentStart = ''
  try {
    await client.query('BEGIN')
    posTransactionOpen = true
    const visitResult = await client.query(
      `SELECT id, appointment_id::text AS appointment_id, registered_by, created_at, voided_at
       FROM pos_visits WHERE ticket_id=$1 FOR UPDATE`, [ticketId]
    )
    const visitRow = visitResult.rows[0] || null
    if (visitRow?.voided_at) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      return res.status(409).json({ error: 'Este ticket ya fue deshecho.' })
    }
    const visit = visitRow
    const stateResult = await client.query('SELECT data FROM pos_state WHERE id=1 FOR UPDATE')
    const state = stateResult.rows[0]?.data || {}
    const currentTicket = findTicketInState(state, ticketId)
    if (!currentTicket) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      return res.status(404).json({ error: 'No se encontró el ticket para corregir.' })
    }
    const hasAppointmentVisit = Boolean(visit?.appointment_id || currentTicket.appointmentId)
    if (req.adminRol === 'gerente' && !hasAppointmentVisit
        && (visit ? visit.registered_by !== 'gerente' : true)) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      return res.status(403).json({ error: 'Solo puedes corregir visitas que registraste tú.' })
    }
    const currentDate = String(currentTicket.date || '').trim()
    if (input.date && String(input.date) !== currentDate) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      return res.status(400).json({ error: 'No se puede cambiar la fecha original de la visita.' })
    }
    const appointmentId = visit?.appointment_id || (currentTicket.appointmentId ? String(currentTicket.appointmentId) : '')
    if (input.appointmentId && String(input.appointmentId) !== String(appointmentId)) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      return res.status(400).json({ error: 'No se puede cambiar la cita asociada a la visita.' })
    }
    if (appointmentId) {
      citaClient = await clientesPool.connect()
      await citaClient.query('BEGIN')
      citaTransactionOpen = true
      const citaResult = await citaClient.query(
        `SELECT id, inicio, status_cita FROM citas WHERE id=$1 FOR UPDATE`, [appointmentId]
      )
      if (!citaResult.rows.length) {
        await client.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(404).json({ error: 'No se encontró la cita asociada.' })
      }
      const cita = citaResult.rows[0]
      appointmentStart = new Date(cita.inicio).toISOString()
      if (!['pendiente', 'finalizada'].includes(cita.status_cita)) {
        await client.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(409).json({ error: 'La cita ya no admite correcciones.' })
      }
      if (!canEditRegisteredVisitForRole(
        req.adminRol,
        visit?.registered_by || currentTicket.registeredBy,
        Boolean(appointmentId),
      )) {
        await client.query('ROLLBACK'); posTransactionOpen = false
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(403).json({ error: 'Solo puedes corregir visitas que registraste tú.' })
      }
    }
    if (items.some((item) => !item || typeof item.serviceId !== 'string' ||
        !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0 || getServicePrice(item.serviceId, currentDate) <= 0)) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      if (citaTransactionOpen) { await citaClient.query('ROLLBACK'); citaTransactionOpen = false }
      return res.status(400).json({ error: 'Los servicios del ticket no son válidos.' })
    }
    const normalizedItems = items.map((item) => ({ serviceId: item.serviceId, quantity: Number(item.quantity) }))
    const normalizedProducts = products.map((item) => ({ ...item, amount: Number(item.amount) }))
    const totals = calculateTicketAmounts(normalizedItems, normalizedProducts, tip, currentDate)
    const participantFallback = currentTicket.participatingBarbers
    const participantResult = normalizeTicketParticipants(
      input.participatingBarbers, currentDate, normalizedItems.length > 0, participantFallback
    )
    if (participantResult.error) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      if (citaTransactionOpen) { await citaClient.query('ROLLBACK'); citaTransactionOpen = false }
      return res.status(400).json({ error: participantResult.error })
    }
    const applyBarberSelectionToDay = req.body?.applyBarberSelectionToDay === true
    if (applyBarberSelectionToDay && !normalizedItems.length) {
      await client.query('ROLLBACK'); posTransactionOpen = false
      if (citaTransactionOpen) { await citaClient.query('ROLLBACK'); citaTransactionOpen = false }
      return res.status(400).json({ error: 'Selecciona servicios antes de aplicar barberos al resto del día.' })
    }
    const updatedTicket = {
      ...currentTicket,
      ...input,
      id: ticketId,
      date: currentDate,
      timestamp: currentTicket.timestamp || input.timestamp || new Date().toISOString(),
      items: normalizedItems,
      participatingBarbers: participantResult.barbers,
      products: normalizedProducts,
      tip: totals.tip,
      subtotal: totals.subtotal,
      total: totals.total,
      registeredBy: visit?.registered_by || currentTicket.registeredBy,
      registeredAt: visit ? new Date(visit.created_at).toISOString() : currentTicket.registeredAt,
      ...(appointmentId ? { appointmentStart: appointmentStart || currentTicket.appointmentStart } : {}),
      ...(appointmentId ? { appointmentId: Number(appointmentId) } : {}),
    }
    delete updatedTicket.barberId
    delete updatedTicket.barberAssignmentHidden
    const nextState = replaceTicketInState(state, currentDate, updatedTicket, applyBarberSelectionToDay)
    const targetRecord = nextState[currentDate]
    if (applyBarberSelectionToDay && targetRecord) {
      targetRecord.barberSelectionDefault = participantResult.barbers
    }
    if (targetRecord?.isClosed && targetRecord.closingCash !== undefined) {
      const total = targetRecord.tickets.reduce((sum, ticket) => (
        sum + calculateTicketAmounts(ticket.items || [], ticket.products || [], ticket.tip || 0, currentDate).total
      ), 0)
      targetRecord.discrepancy = Number(targetRecord.closingCash) - total
    }
    await client.query('UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1', [JSON.stringify(nextState)])
    if (visit) {
      await client.query(
        `UPDATE pos_visits SET visit_date=$2::date, client_phone=$3, client_name=$4, ticket_data=$5::jsonb
         WHERE id=$1 AND voided_at IS NULL`,
        [visit.id, currentDate, updatedTicket.clientPhone || null, updatedTicket.clientName || null, JSON.stringify(updatedTicket)]
      )
    }
    await client.query('COMMIT')
    posTransactionOpen = false
    if (citaTransactionOpen) { await citaClient.query('COMMIT'); citaTransactionOpen = false }
    return res.json({ ok: true, ticket: updatedTicket,
      ...(applyBarberSelectionToDay ? {barberSelectionDefault: participantResult.barbers} : {}) })
  } catch (err) {
    if (posTransactionOpen) await client.query('ROLLBACK').catch(() => {})
    if (citaTransactionOpen) await citaClient.query('ROLLBACK').catch(() => {})
    console.error('PUT /api/admin/visitas/:ticketId error:', err.message)
    return res.status(500).json({ error: 'No se pudo corregir el registro de la visita.' })
  } finally {
    client.release()
    citaClient?.release()
  }
})

router.delete('/visitas/:ticketId', async (req, res) => {
  const ticketId = String(req.params.ticketId || '').trim()
  if (!ticketId || ticketId.length > 100) return res.status(400).json({ error: 'El ticket no es válido.' })

  let citaClient = null
  let citaTransactionOpen = false
  let client = null
  let transactionOpen = false
  let appointmentId = ''
  let cita = null
  let deletionPlan = null
  let appointmentStatusAfter = null
  try {
    const visitHint = await pool.query(
      `SELECT id, appointment_id::text AS appointment_id, registered_by, voided_at
       FROM pos_visits WHERE ticket_id=$1 LIMIT 1`, [ticketId]
    )
    const hintedVisit = visitHint.rows[0] || null
    if (hintedVisit?.voided_at) return res.status(409).json({ error: 'Este ticket ya fue deshecho.' })
    if (!canUndoRegisteredRecord(req.adminRol, hintedVisit?.registered_by)) {
      return res.status(403).json({ error: 'Solo puedes deshacer tickets o visitas que registraste tú.' })
    }
    appointmentId = hintedVisit?.appointment_id || ''
    if (!appointmentId) {
      const statePreview = await pool.query('SELECT data FROM pos_state WHERE id=1')
      appointmentId = findTicketInState(statePreview.rows[0]?.data || {}, ticketId)?.appointmentId
        ? String(findTicketInState(statePreview.rows[0]?.data || {}, ticketId).appointmentId) : ''
    }
    if (appointmentId) {
      citaClient = await clientesPool.connect()
      await citaClient.query('BEGIN')
      citaTransactionOpen = true
      const citaResult = await citaClient.query(
        `SELECT id, inicio, status_cita FROM citas WHERE id=$1 FOR UPDATE`, [appointmentId]
      )
      if (!citaResult.rows.length) {
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(404).json({ error: 'No se encontró la cita asociada.' })
      }
      cita = citaResult.rows[0]
      if (!['pendiente', 'finalizada'].includes(cita.status_cita)) {
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(409).json({ error: 'La cita ya no admite correcciones.' })
      }
      deletionPlan = planVisitDeletion({
        appointmentStatus: cita.status_cita,
        appointmentStart: cita.inicio,
        confirmedAfterTwoHours: req.body?.confirmAfterTwoHours === true,
      })
      if (!isVisitDeletionAllowedForRole(req.adminRol, deletionPlan)) {
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(403).json({
          error: 'Solo un administrador puede marcar una inasistencia. Pídeselo a un administrador.',
        })
      }
      if (deletionPlan.confirmationRequired) {
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(409).json({
          error: 'Ya transcurrieron 2 horas; confirma para marcar la cita como inasistencia y notificar al cliente.',
          confirmationRequired: true,
        })
      }
      if (!deletionPlan.allowed) {
        await citaClient.query('ROLLBACK'); citaTransactionOpen = false
        return res.status(409).json({ error: 'La cita ya no admite correcciones.' })
      }
    }

    client = await pool.connect()
    await client.query('BEGIN')
    transactionOpen = true
    const visitResult = await client.query(
      `SELECT id, appointment_id::text AS appointment_id, registered_by, voided_at
       FROM pos_visits WHERE ticket_id=$1 FOR UPDATE`,
      [ticketId]
    )
    const visit = visitResult.rows[0] || null
    if (visit?.voided_at) {
      await client.query('ROLLBACK')
      transactionOpen = false
      return res.status(409).json({ error: 'Este ticket ya fue deshecho.' })
    }
    if (!canUndoRegisteredRecord(req.adminRol, visit?.registered_by)) {
      await client.query('ROLLBACK')
      transactionOpen = false
      if (citaTransactionOpen) { await citaClient.query('ROLLBACK'); citaTransactionOpen = false }
      return res.status(403).json({ error: 'Solo puedes deshacer tickets o visitas que registraste tú.' })
    }

    const stateResult = await client.query('SELECT data FROM pos_state WHERE id=1 FOR UPDATE')
    const state = stateResult.rows[0]?.data || {}
    const wasInPosState = Object.values(state).some((record) => (
      Array.isArray(record?.tickets) && record.tickets.some((ticket) => String(ticket.id) === ticketId)
    ))
    if (!visit && !wasInPosState) {
      await client.query('ROLLBACK')
      transactionOpen = false
      if (citaTransactionOpen) { await citaClient.query('ROLLBACK'); citaTransactionOpen = false }
      return res.status(404).json({ error: 'No se encontró el ticket.' })
    }

    const nextState = removeTicketsByIdFromPosState(state, new Set([ticketId]))
    for (const [date, record] of Object.entries(nextState)) {
      const previousRecord = state[date]
      if (!previousRecord?.isClosed || previousRecord.closingCash === undefined
          || !(previousRecord.tickets || []).some((ticket) => String(ticket.id) === ticketId)) continue
      const total = (record.tickets || []).reduce((sum, ticket) => (
        sum + calculateTicketAmounts(ticket.items || [], ticket.products || [], ticket.tip || 0, date).total
      ), 0)
      record.discrepancy = Number(previousRecord.closingCash) - total
    }
    await client.query(
      `UPDATE pos_state SET data=$1::jsonb, updated_at=now() WHERE id=1`,
      [JSON.stringify(nextState)]
    )
    let voidedAt = new Date().toISOString()
    if (visit) {
      const defaultReason = deletionPlan?.markNoShow
        ? 'Registro de visita eliminado después de dos horas con confirmación'
        : 'Registro de visita eliminado antes de dos horas'
      const voidReason = String(req.body?.reason || defaultReason).trim().slice(0, 300)
      const updated = await client.query(
        `UPDATE pos_visits
         SET voided_at=now(), voided_by=$2, void_reason=$3
         WHERE id=$1 AND voided_at IS NULL
         RETURNING voided_at`,
        [visit.id, req.adminRol, voidReason]
      )
      if (!updated.rows.length) throw new Error('El ticket cambió mientras se deshacía el registro.')
      voidedAt = new Date(updated.rows[0].voided_at).toISOString()
    }
    if (citaClient && cita?.status_cita === 'finalizada' && !deletionPlan?.markNoShow) {
      const restored = await citaClient.query(
        `UPDATE citas SET status_cita='pendiente', estado_recordatorio='apagado'
         WHERE id=$1 AND status_cita='finalizada' RETURNING id`,
        [appointmentId]
      )
      if (!restored.rows.length) throw new Error('No se pudo restaurar la cita a pendiente.')
    }
    appointmentStatusAfter = deletionPlan?.nextAppointmentStatus || null
    await client.query('COMMIT')
    transactionOpen = false
    if (citaTransactionOpen) { await citaClient.query('COMMIT'); citaTransactionOpen = false }

    if (deletionPlan?.markNoShow && appointmentId) {
      let noShowResult = null
      let noShowError = ''
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 30000)
        let response
        try {
          response = await fetch(`http://127.0.0.1:${PORT}/api/admin/citas/${appointmentId}/inasistencia`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-umbra-pin': ADMIN_PIN,
              'x-umbra-auto-no-show': NOTIFY_TOKEN,
            },
            body: JSON.stringify({automatic: true, confirmedVisitDeletion: true}),
            signal: controller.signal,
          })
        } finally {
          clearTimeout(timeout)
        }
        noShowResult = await response.json().catch(() => ({}))
        if (!response.ok && response.status !== 409) {
          noShowError = String(noShowResult?.error || `No-show respondió ${response.status}`)
          noShowResult = null
        }
        if (response.status === 409) noShowResult = null
      } catch (error) {
        noShowError = error instanceof Error ? error.message : String(error)
      }

      if (!noShowResult) {
        const currentStatus = await clientesPool.query(
          `SELECT status_cita FROM citas WHERE id=$1`, [appointmentId]
        )
        if (currentStatus.rows[0]?.status_cita !== 'inasistencia') {
          console.error('No-show confirmado pendiente de reintento:', appointmentId, noShowError)
          return res.status(202).json({
            ok: true, ticketId, voidedAt, voidedBy: req.adminRol,
            appointmentStatus: currentStatus.rows[0]?.status_cita || 'finalizada',
            statusSyncPending: true,
          })
        }
        const [notification, calendar] = await Promise.all([
          pool.query(
            `SELECT inasistencia_sent_at FROM auto_inasistencia_notificaciones WHERE cita_id=$1`,
            [appointmentId]
          ),
          clientesPool.query(`SELECT estado_recordatorio FROM citas WHERE id=$1`, [appointmentId]),
        ])
        noShowResult = {
          ok: true,
          cita_id: Number(appointmentId),
          notificationSent: Boolean(notification.rows[0]?.inasistencia_sent_at),
          calendarColorApplied: calendar.rows[0]?.estado_recordatorio === 'inasistencia_pintado',
        }
      }
      appointmentStatusAfter = 'inasistencia'
      return res.json({
        ok: true, ticketId, voidedAt, voidedBy: req.adminRol,
        appointmentStatus: appointmentStatusAfter,
        noShowNotificationSent: noShowResult.notificationSent === true,
        noShowCalendarColorApplied: noShowResult.calendarColorApplied === true,
      })
    }

    return res.json({ ok: true, ticketId, voidedAt, voidedBy: req.adminRol,
      appointmentStatus: appointmentStatusAfter })
  } catch (err) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    if (citaTransactionOpen) await citaClient.query('ROLLBACK').catch(() => {})
    console.error('DELETE /api/admin/visitas/:ticketId error:', err.message)
    return res.status(500).json({ error: 'No se pudo deshacer el registro de la visita.' })
  } finally {
    client?.release()
    citaClient?.release()
  }
})

// GET /api/admin/citas/:id
router.get('/citas/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10)
    if (!id) return res.status(400).json({ error: 'ID de cita inválido' })

    const result = await clientesPool.query(
      `SELECT c.*, u.nombre AS cliente_nombre, u.estado AS cliente_estado
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono = c.cliente_telefono
       WHERE c.id = $1`,
      [id]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Cita no encontrada' })
    }
    const cita = result.rows[0]
    if (req.adminRol === 'gerente' && !isManagerAppointmentVisible(cita)) {
      return res.status(403).json({
        error_code: 'cita_fuera_de_agenda',
        error: 'El gerente solo puede consultar citas de hoy y los próximos 7 días.',
      })
    }
    const visit = await pool.query(
      `SELECT ticket_id, registered_by, created_at, ticket_data
       FROM pos_visits WHERE appointment_id=$1 AND voided_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
      [id]
    )
    const visitRow = visit.rows[0]
    if (req.adminRol === 'gerente') {
      const previous = await clientesPool.query(
        `SELECT inicio, status_cita
         FROM citas
         WHERE cliente_telefono=$1 AND id<>$2 AND inicio<$3
         ORDER BY inicio DESC`,
        [cita.cliente_telefono, id, cita.inicio],
      )
      return res.json({
        id: Number(cita.id),
        inicio: cita.inicio,
        fin: cita.fin,
        status_cita: cita.status_cita,
        fecha_creacion: cita.fecha_creacion,
        source: cita.source,
        cliente_nombre: String(cita.cliente_nombre || '').trim() || 'Cliente sin registro',
        visit_registered: Boolean(visitRow),
        ...(visitRow ? {
          visit_ticket_id: visitRow.ticket_id,
          visit_registered_by: visitRow.registered_by,
          visit_registered_at: visitRow.created_at,
          visit_ticket: visitRow.ticket_data,
        } : {}),
        historial: previous.rows.map((item) => ({
          inicio: item.inicio,
          status_cita: item.status_cita,
        })),
      })
    }
    res.json({
      ...cita,
      visit_registered: Boolean(visitRow),
      ...(visitRow ? {
        visit_ticket_id: visitRow.ticket_id,
        visit_registered_by: visitRow.registered_by,
        visit_registered_at: visitRow.created_at,
        visit_ticket: visitRow.ticket_data,
      } : {}),
    })
  } catch (err) {
    console.error('GET /api/admin/citas/:id error:', err.message)
    res.status(500).json({ error: 'No se pudo consultar la cita' })
  }
})

// GET /api/admin/clientes/:telefono/citas?page=&limit=
// Historial completo de citas de un cliente: TODOS los estados (incluye
// canceladas) y sin ventana de fechas; más recientes primero.
router.get('/clientes/:telefono/citas', async (req, res) => {
  try {
    const telefono = String(req.params.telefono || '').trim()
    if (!telefono) return res.status(400).json({ error: 'Teléfono inválido' })

    const page = Math.max(1, parseInt(req.query.page, 10) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 15))
    const offset = (page - 1) * limit

    const countResult = await clientesPool.query(
      `SELECT COUNT(*)::int AS total FROM citas WHERE cliente_telefono = $1`,
      [telefono]
    )

    const result = await clientesPool.query(
      `SELECT c.id, c.cliente_telefono, c.inicio, c.fin, c.status_cita, c.fecha_creacion,
              u.nombre AS cliente_nombre, u.estado AS cliente_estado
       FROM citas c
       LEFT JOIN usuarios_chatbot u ON u.telefono = c.cliente_telefono
       WHERE c.cliente_telefono = $1
       ORDER BY c.inicio DESC
       LIMIT $2 OFFSET $3`,
      [telefono, limit, offset]
    )

    const appointmentIds = result.rows.map((row) => Number(row.id)).filter(Number.isSafeInteger)
    const visits = appointmentIds.length
      ? await pool.query(
        `SELECT appointment_id::text AS appointment_id, ticket_id, registered_by, created_at, ticket_data
         FROM pos_visits WHERE appointment_id=ANY($1::bigint[]) AND voided_at IS NULL
         ORDER BY created_at DESC`,
        [appointmentIds]
      )
      : {rows: []}
    const visitsByAppointment = new Map()
    for (const visit of visits.rows) {
      if (!visitsByAppointment.has(String(visit.appointment_id))) {
        visitsByAppointment.set(String(visit.appointment_id), visit)
      }
    }

    res.json({
      data: result.rows.map((appointment) => {
        const visit = visitsByAppointment.get(String(appointment.id))
        return {
          ...appointment,
          visit_registered: Boolean(visit),
          ...(visit ? {
            visit_ticket_id: visit.ticket_id,
            visit_registered_by: visit.registered_by,
            visit_registered_at: visit.created_at,
            visit_ticket: visit.ticket_data,
          } : {}),
        }
      }),
      pagination: {
        page,
        limit,
        total: countResult.rows[0]?.total ?? 0,
        totalPages: Math.max(1, Math.ceil((countResult.rows[0]?.total ?? 0) / limit)),
      },
    })
  } catch (err) {
    console.error('GET /api/admin/clientes/:telefono/citas error:', err.message)
    res.status(500).json({ error: 'No se pudieron consultar las citas del cliente' })
  }
})

// POST /api/admin/citas/:id/cancelar
// Cancelación manual desde el POS: borra el evento de Google Calendar (vía
// n8n interno, que tiene la credencial real) y marca la cita como cancelada
// en la BD clientes. El trigger gestion_central_citas ajusta los contadores
// del cliente (citas_activas -1, citas_canceladas +1).
// Regla estricta: si el borrado de Calendar falla, NO se marca cancelada en BD.
router.post('/citas/:id/cancelar', async (req, res) => {
  if (!canCancelAppointmentForRole(req.adminRol)) {
    return res.status(403).json({ error: 'Solo administración puede cancelar citas.' })
  }
  const client = await clientesPool.connect()
  let transactionOpen = false
  let citaId = null
  let calendarSnapshot = null
  let cancellationCommitted = false
  try {
    const id = parseInt(req.params.id, 10)
    citaId = id
    if (!id) return res.status(400).json({ error: 'ID de cita inválido' })

    await client.query('BEGIN')
    transactionOpen = true

    const citaResult = await client.query(
      `SELECT * FROM citas WHERE id = $1 FOR UPDATE`,
      [id]
    )
    if (citaResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Cita no encontrada' })
    }
    const cita = citaResult.rows[0]

    // Idempotencia: ya cancelada
    if (cita.status_cita === 'cancelada') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Esta cita ya fue cancelada.' })
    }
    if (cita.status_cita !== 'pendiente') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: `Solo se pueden cancelar citas pendientes (estado actual: ${cita.status_cita}).` })
    }
    if (!canCancelAppointment({status: cita.status_cita, appointmentStart: cita.inicio})) {
      await client.query('ROLLBACK')
      transactionOpen = false
      return res.status(409).json({ error: 'La cita ya cumplió el plazo de inasistencia automática.' })
    }
    const calendarRequest = buildCalendarCancellationRequest(cita)
    if (!calendarRequest) {
      await client.query('ROLLBACK')
      transactionOpen = false
      return res.status(409).json({ error: 'La cita no tiene un evento de Google Calendar vinculado; no se modificó ninguno de los sistemas.' })
    }

    // 1) Borrar exactamente el evento asociado a esta cita. El workflow de n8n
    // solo toca Google Calendar; la fila sigue bloqueada aquí para serializar
    // la cancelación contra la inasistencia automática.
    let calOk = false
    let calDeleted = false
    let calMotivo = ''
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 20000)
      const resp = await fetch(`${N8N_INTERNAL_URL}${N8N_CANCEL_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-notify-token': NOTIFY_TOKEN },
        body: JSON.stringify(calendarRequest),
        signal: ctrl.signal,
      })
      clearTimeout(timer)
      const body = await resp.json().catch(() => ({}))
      if (resp.ok && body.ok && (body.deleted === true || body.motivo === 'no_encontrado')) {
        calOk = true
        calDeleted = !!body.deleted
        calMotivo = body.motivo || ''
        if (calDeleted && body.snapshot && body.CitaId === String(id)) {
          calendarSnapshot = body.snapshot
        }
      } else {
        console.error('n8n cancel webhook falló:', resp.status, JSON.stringify(body).slice(0, 300))
      }
    } catch (err) {
      console.error('n8n cancel webhook error:', err.message)
    }

    if (!calOk) {
      await client.query('ROLLBACK')
      transactionOpen = false
      return res.status(502).json({ error: 'No se pudo eliminar el evento de Google Calendar. Cita NO cancelada.' })
    }

    // 2) Marcar cita cancelada en BD (el trigger ajusta contadores del cliente)
    const canceled = await client.query(
      `UPDATE citas SET status_cita = 'cancelada', estado_recordatorio = 'apagado'
       WHERE id = $1 AND status_cita='pendiente' RETURNING id`,
      [id]
    )
    if (!canceled.rows.length) throw new Error('La cita dejó de estar pendiente durante la cancelación.')

    // 3) Auditoría
    await client.query(
      `INSERT INTO admin_audit (admin_user, accion, cliente_telefono, cita_id, detalle)
       VALUES ($1, 'cancelar_cita', $2, $3, $4::jsonb)`,
      [req.adminUser || 'admin', cita.cliente_telefono, id,
       JSON.stringify({ inicio: cita.inicio, calendario_ok: calOk, calendario_deleted: calDeleted, calendario_motivo: calMotivo })]
    )

    await client.query('COMMIT')
    transactionOpen = false
    cancellationCommitted = true

    // Una cancelación nunca debe dejar un aviso de inasistencia o baneo pendiente.
    await pool.query(
      `UPDATE auto_inasistencia_notificaciones
       SET cancelled_at=COALESCE(cancelled_at,now()),
           cancelled_by=COALESCE(cancelled_by,$2),
           cancellation_reason=COALESCE(cancellation_reason,'La cita fue cancelada.')
       WHERE cita_id=$1 AND cancelled_at IS NULL`,
      [id, req.adminRol]
    ).catch((error) => console.error('No se pudo cerrar la notificación de una cita cancelada:', error.message))

    // 4) Si se liberó un espacio en Calendar, avisar a la lista de espera
    //    (fire-and-forget: no bloquea ni compromete la respuesta al POS).
    if (calDeleted || calMotivo === 'no_encontrado') {
      const fechaDeseada = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Mexico_City',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(cita.inicio)
      fetch(`${N8N_INTERNAL_URL}${N8N_WAITLIST_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ FechaDeseada: fechaDeseada }),
      }).catch((err) => console.error('n8n waitlist webhook error:', err.message))
    }

    res.json({
      ok: true,
      cita_id: id,
      cancelada: true,
      calendario: { eliminado: calDeleted, motivo: calMotivo || null },
      mensaje:
        calDeleted || calMotivo === 'no_encontrado'
          ? 'Cita cancelada. Se eliminó el evento de Google Calendar y se actualizó la base de datos.'
          : 'Cita cancelada. No se encontró el evento en Google Calendar; la cita quedó actualizada en la base de datos.',
    })
  } catch (err) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    if (calendarSnapshot && citaId && !cancellationCommitted) {
      try {
        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 20000)
        const restored = await fetch(`${N8N_INTERNAL_URL}${N8N_CANCEL_PATH}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-notify-token': NOTIFY_TOKEN },
          body: JSON.stringify({action: 'restore', CitaId: String(citaId), snapshot: calendarSnapshot}),
          signal: ctrl.signal,
        })
        clearTimeout(timer)
        const result = await restored.json().catch(() => ({}))
        if (!restored.ok || result.ok !== true || result.restored !== true || !result.GoogleEventId) {
          throw new Error(`Calendar no confirmó restauración (${restored.status}).`)
        }
        const linked = await clientesPool.query(
          `UPDATE citas SET google_event_id=$2
           WHERE id=$1 AND status_cita='pendiente' RETURNING id`,
          [citaId, String(result.GoogleEventId)]
        )
        if (!linked.rows.length) throw new Error('El evento se restauró, pero no se pudo enlazar a la cita pendiente.')
        console.error('Cancelación compensada; se restauró el evento y la cita sigue pendiente:', citaId)
        return res.status(500).json({
          error: 'No se pudo guardar la cancelación. El evento se restauró y la cita continúa pendiente.',
        })
      } catch (restoreError) {
        console.error('Fallo al compensar la cancelación; revisar Calendar y BD:', citaId, restoreError.message)
      }
    }
    console.error('POST /api/admin/citas/:id/cancelar error:', err.message)
    res.status(500).json({ error: 'No se pudo cancelar la cita' })
  } finally {
    client.release()
  }
})

// POST /api/admin/citas/:id/inasistencia
// Marca una inasistencia y bloquea nuevas citas al alcanzar dos inasistencias.
router.post('/citas/:id/inasistencia', async (req, res) => {
  const automatic = req.headers['x-umbra-auto-no-show'] === NOTIFY_TOKEN
  if (!automatic) {
    return res.status(403).json({ error: 'Las inasistencias se registran automáticamente; no se marcan manualmente.' })
  }
  const client = await clientesPool.connect()
  let notificationLockClient = null
  let notificationLockHeld = false
  try {
    const id = parseInt(req.params.id, 10)
    if (!id) return res.status(400).json({ error: 'ID de cita inválido' })

    await client.query('BEGIN')

    // Bloquear la cita para evitar dobles inasistencias concurrentes
    const citaResult = await client.query(
      `SELECT * FROM citas WHERE id = $1 FOR UPDATE`,
      [id]
    )
    if (citaResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Cita no encontrada' })
    }
    const cita = citaResult.rows[0]
    const actor = 'auto:inasistencia'

    // Validación idempotente: ya marcada como inasistencia
    if (cita.status_cita === 'inasistencia') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Esta cita ya fue marcada como inasistencia.' })
    }
    if (!isNoShowDue(cita.inicio)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'La inasistencia se registra automáticamente dos horas después de la cita.' })
    }
    if (!['pendiente', 'finalizada'].includes(cita.status_cita)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Esta cita no está pendiente de una inasistencia.' })
    }
    const visits = await pool.query(
      `SELECT voided_at, void_reason FROM pos_visits WHERE appointment_id=$1`, [id]
    )
    if (visits.rows.some((visit) => !visit.voided_at)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'La visita ya fue registrada; no se puede marcar como inasistencia.' })
    }
    const hasVoidedVisit = visits.rows.some((visit) => (
      visit.voided_at && visit.void_reason !== 'Caja reiniciada por admin'
    ))
    const confirmedVisitDeletion = req.body?.confirmedVisitDeletion === true && hasVoidedVisit
    if (cita.status_cita === 'finalizada' && visits.rows.length > 0 && !hasVoidedVisit) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'La cita está finalizada y no tiene una visita anulada.' })
    }
    const activation = await pool.query('SELECT enabled_at FROM auto_inasistencia_config WHERE id=1')
    const activeSince = activation.rows[0]?.enabled_at
    const inHistoricalCutoff = activeSince
      && new Date(cita.inicio).getTime() < new Date(activeSince).getTime() - 2 * 60 * 60 * 1000
    const explicitlyUndoneToday = cita.status_cita === 'finalizada' && hasVoidedVisit && isSameMexicoDay(cita.inicio)
    if (cita.status_cita === 'finalizada' && !confirmedVisitDeletion && !explicitlyUndoneToday) {
      await client.query('ROLLBACK')
      return res.status(409).json({
        error: 'Una cita finalizada solo puede registrarse como inasistencia al confirmar la anulación de una visita POS.',
      })
    }
    if (inHistoricalCutoff && !explicitlyUndoneToday && !confirmedVisitDeletion) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'La inasistencia automática aplica a citas cuyo periodo de corrección comenzó después de su activación.' })
    }
    const telefono = cita.cliente_telefono

    // Obtener cliente
    const clientResult = await client.query(
      `SELECT nombre, inasistencias, estado
       FROM usuarios_chatbot WHERE telefono = $1 FOR UPDATE`,
      [telefono]
    )
    if (clientResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Cliente no encontrado' })
    }
    const cliente = clientResult.rows[0]

    // Motivo automático estructurado
    const motivoAuto = `Inasistencia a cita del ${formatDateMexico(cita.inicio)}.`

    // Keep the outbox sender out until the appointment and its notification
    // record have both committed. The appointment row is locked first to keep
    // lock ordering consistent with administrative corrections.
    notificationLockClient = await pool.connect()
    await notificationLockClient.query('SELECT pg_advisory_lock(720124, 2)')
    notificationLockHeld = true

    // 1) Actualizar cita.
    // El trigger gestion_central_citas actualiza automáticamente los contadores
    // del cliente (citas_activas -1, inasistencias +1). Aquí NO se tocan para
    // evitar dobles decrementos.
    await client.query(
      `UPDATE citas SET status_cita = 'inasistencia', estado_recordatorio = 'apagado' WHERE id = $1`,
      [id]
    )
    if (cita.status_cita === 'finalizada') {
      // An undone visit is reclassified from finalizada; gestion_central_citas
      // only counts pending->inasistencia transitions.
      await client.query(
        `UPDATE usuarios_chatbot
         SET inasistencias=COALESCE(inasistencias,0)+1,
             total_citas=GREATEST(COALESCE(total_citas,0)-1,0)
         WHERE telefono=$1`,
        [telefono]
      )
    }
    // One manual counter adjustment is required for finalizada -> inasistencia;
    // the trigger only handles pendiente -> inasistencia.

    // Leer el conteo posterior al trigger de citas.
    const finalResult = await client.query(
      `SELECT inasistencias, citas_activas, estado
       FROM usuarios_chatbot WHERE telefono = $1`,
      [telefono]
    )
    const final_ = finalResult.rows[0] || {}
    const nuevasInasistencias = Number(final_.inasistencias || 0)
    const banRequired = shouldAutoBanForNoShows({
      inasistencias: nuevasInasistencias,
      estado: final_.estado,
    })
    if (banRequired) {
      await client.query(
        `UPDATE usuarios_chatbot SET estado='baneado',fecha_actualizacion=now() WHERE telefono=$1`,
        [telefono]
      )
      await client.query(
        `INSERT INTO ban_historial (cliente_telefono,accion,motivo,admin_user)
         VALUES ($1,'ban',$2,$3)`,
        [telefono, 'Bloqueo automático al alcanzar dos inasistencias.', actor]
      )
      final_.estado = 'baneado'
    }

    await pool.query(
      `INSERT INTO auto_inasistencia_notificaciones
         (cita_id, telefono, inicio, fin, motivo, ban_required,
           inasistencias, no_show_policy_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 2)
        ON CONFLICT (cita_id) DO UPDATE SET
          telefono=EXCLUDED.telefono, inicio=EXCLUDED.inicio, fin=EXCLUDED.fin,
           motivo=EXCLUDED.motivo,
           ban_required=CASE
             WHEN auto_inasistencia_notificaciones.ban_sent_at IS NULL
               THEN EXCLUDED.ban_required ELSE FALSE END,
           inasistencias=EXCLUDED.inasistencias, no_show_policy_version=2,
          cancelled_at=NULL, cancelled_by=NULL, cancellation_reason=NULL,
          last_error=NULL
       `,
      [id, telefono, cita.inicio, cita.fin, motivoAuto, banRequired,
        nuevasInasistencias]
    )

    await client.query(
      `INSERT INTO admin_audit (admin_user,accion,cliente_telefono,cita_id,detalle)
       VALUES ($1,'inasistencia',$2,$3,$4::jsonb)`,
      [actor, telefono, id, JSON.stringify({motivo:motivoAuto,inasistencias:nuevasInasistencias,banRequired})]
    )

    await client.query('COMMIT')
    if (notificationLockHeld) {
      await notificationLockClient.query('SELECT pg_advisory_unlock(720124, 2)')
      notificationLockHeld = false
      notificationLockClient.release()
      notificationLockClient = null
    }

    // Al borrar una visita con confirmación después de dos horas, intenta enviar
    // la plantilla y colorear Calendar antes de responder; ambas colas reintentan
    // automáticamente si el proveedor no confirma el primer intento.
    if (confirmedVisitDeletion) {
      await Promise.all([flushNoShowNotificationQueue(), flushNoShowCalendarColorQueue()])
    } else {
      void flushNoShowNotificationQueue()
      void flushNoShowCalendarColorQueue()
    }

    let notificationSent = false
    let calendarColorApplied = false
    if (confirmedVisitDeletion) {
      const [notification, calendar] = await Promise.all([
        pool.query(
          `SELECT inasistencia_sent_at FROM auto_inasistencia_notificaciones WHERE cita_id=$1`, [id]
        ),
        clientesPool.query(
          `SELECT estado_recordatorio FROM citas WHERE id=$1`, [id]
        ),
      ])
      notificationSent = Boolean(notification.rows[0]?.inasistencia_sent_at)
      calendarColorApplied = calendar.rows[0]?.estado_recordatorio === 'inasistencia_pintado'
    }

    res.json({
      ok: true,
      cita_id: id,
      nuevasInasistencias,
      nuevasCitasActivas: final_.citas_activas ?? 0,
      bloqueado: banRequired,
      estado: final_.estado || cliente.estado || 'activo',
      ...(confirmedVisitDeletion ? {notificationSent, calendarColorApplied} : {}),
      mensaje: banRequired
        ? 'Inasistencia registrada; el cliente alcanzó dos inasistencias y quedó bloqueado.'
        : 'Inasistencia registrada.',
    })
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('POST /api/admin/citas/:id/inasistencia error:', err.message)
    res.status(500).json({ error: 'No se pudo registrar la inasistencia' })
  } finally {
    if (notificationLockHeld) {
      await notificationLockClient.query('SELECT pg_advisory_unlock(720124, 2)').catch(() => {})
    }
    notificationLockClient?.release()
    client.release()
  }
})

// POST /api/admin/clientes/:telefono/ban
router.post('/clientes/:telefono/ban', async (req, res) => {
  const client = await clientesPool.connect()
  try {
    const telefono = req.params.telefono
    const motivo = String(req.body?.motivo || '').trim()

    await client.query('BEGIN')
    const clientResult = await client.query(
      `SELECT nombre, estado FROM usuarios_chatbot WHERE telefono = $1 FOR UPDATE`,
      [telefono]
    )
    if (clientResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Cliente no encontrado' })
    }
    const cliente = clientResult.rows[0]
    if (cliente.estado === 'baneado') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'El cliente ya está baneado.' })
    }

    await client.query(
      `UPDATE usuarios_chatbot SET estado = 'baneado', fecha_actualizacion = now() WHERE telefono = $1`,
      [telefono]
    )
    await client.query(
      `INSERT INTO ban_historial (cliente_telefono, accion, motivo, admin_user)
       VALUES ($1, 'ban', $2, $3)`,
      [telefono, motivo || null, req.adminUser || 'admin']
    )
    await client.query(
      `INSERT INTO admin_audit (admin_user, accion, cliente_telefono, detalle)
       VALUES ($1, 'ban', $2, $3::jsonb)`,
      [req.adminUser || 'admin', telefono, JSON.stringify({ motivo })]
    )
    await client.query('COMMIT')

    sendNotify({
      tipo: 'ban_manual',
      telefono,
      motivo: motivo || 'Bloqueado por el equipo de UMBRA.',
    })

    res.json({ ok: true, estado: 'baneado', mensaje: 'Cliente baneado. Ya no podrá crear nuevas citas.' })
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('POST /api/admin/clientes/:telefono/ban error:', err.message)
    res.status(500).json({ error: 'No se pudo banear al cliente' })
  } finally {
    client.release()
  }
})

// POST /api/admin/clientes/:telefono/unban
router.post('/clientes/:telefono/unban', async (req, res) => {
  const client = await clientesPool.connect()
  try {
    const telefono = req.params.telefono
    const motivo = String(req.body?.motivo || '').trim()

    await client.query('BEGIN')
    const clientResult = await client.query(
      `SELECT nombre, estado FROM usuarios_chatbot WHERE telefono = $1 FOR UPDATE`,
      [telefono]
    )
    if (clientResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Cliente no encontrado' })
    }
    const cliente = clientResult.rows[0]
    if (cliente.estado !== 'baneado') {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'El cliente no está baneado.' })
    }

    await client.query(
      `UPDATE usuarios_chatbot SET estado = 'activo', fecha_actualizacion = now() WHERE telefono = $1`,
      [telefono]
    )
    await client.query(
      `INSERT INTO ban_historial (cliente_telefono, accion, motivo, admin_user)
       VALUES ($1, 'unban', $2, $3)`,
      [telefono, motivo || null, req.adminUser || 'admin']
    )
    await client.query(
      `INSERT INTO admin_audit (admin_user, accion, cliente_telefono, detalle)
       VALUES ($1, 'unban', $2, $3::jsonb)`,
      [req.adminUser || 'admin', telefono, JSON.stringify({ motivo })]
    )
    await client.query('COMMIT')

    res.json({ ok: true, estado: 'activo', mensaje: 'Cliente desbaneado. Estado restaurado a activo.' })
  } catch (err) {
    await client.query('ROLLBACK')
    console.error('POST /api/admin/clientes/:telefono/unban error:', err.message)
    res.status(500).json({ error: 'No se pudo desbanear al cliente' })
  } finally {
    client.release()
  }
})

// ---- Retardos de barberos (admin y gerente) ----
// La fecha siempre es la fecha local de México; se admite un retardo por barbero/día.
router.post('/retardos/preview', async (req, res) => {
  try {
    const editId = Number(req.body?.excludeId)
    const editing = Number.isSafeInteger(editId) && editId > 0
    const preview = editing
      ? calculateRetardoForDate(req.body?.barberId, req.body?.arrivalTime, String(req.body?.attendanceDate || ''))
      : calculateRetardo(req.body?.barberId, req.body?.arrivalTime)
    if (!preview.ok) return res.status(400).json({ error: preview.error })
    const existing = await pool.query(
      `SELECT id FROM retardos_barberos
       WHERE barber_id=$1 AND attendance_date=$2::date AND voided_at IS NULL
         AND ($3::bigint IS NULL OR id<>$3::bigint) LIMIT 1`,
      [preview.barberId, preview.attendanceDate, editing ? editId : null]
    )
    return res.json({
      ...preview,
      alreadyRegistered: existing.rows.length > 0,
      registeredBy: req.adminRol,
      message: preview.eligible
        ? `Se descontarán $${preview.deductionAmount} a ${preview.barberId}.`
        : 'No aplica descuento: el retardo se cuenta desde las 9:10 a. m.',
    })
  } catch (err) {
    console.error('POST /api/admin/retardos/preview error:', err.message)
    return res.status(500).json({ error: 'No se pudo calcular el descuento.' })
  }
})

router.post('/retardos', async (req, res) => {
  if (req.body?.confirmed !== true) {
    return res.status(400).json({ error: 'Confirma el descuento antes de guardar el retardo.' })
  }
  const preview = calculateRetardo(req.body?.barberId, req.body?.arrivalTime)
  if (!preview.ok) return res.status(400).json({ error: preview.error })
  if (!preview.eligible || preview.deductionAmount <= 0) {
    return res.status(422).json({ error: 'La hora registrada no genera descuento por retardo.' })
  }

  const client = await pool.connect()
  let transactionOpen = false
  try {
    await client.query('BEGIN')
    transactionOpen = true
    const inserted = await client.query(
      `INSERT INTO retardos_barberos
         (barber_id, attendance_date, arrival_time, late_minutes, deduction_amount, registered_by)
       VALUES ($1, $2::date, $3::time, $4, $5, $6)
       ON CONFLICT (barber_id, attendance_date) WHERE voided_at IS NULL DO NOTHING
       RETURNING id, barber_id, attendance_date::text AS attendance_date,
                 to_char(arrival_time,'HH24:MI') AS arrival_time, late_minutes,
                 deduction_amount::float8 AS deduction_amount, registered_by, registered_at`,
      [preview.barberId, preview.attendanceDate, preview.arrivalTime, preview.lateMinutes,
        preview.deductionAmount, req.adminRol]
    )
    if (!inserted.rows.length) {
      await client.query('ROLLBACK')
      transactionOpen = false
      return res.status(409).json({ error: 'Ya existe un retardo para este barbero en la fecha de hoy.' })
    }
    await client.query('COMMIT')
    transactionOpen = false
    const row = inserted.rows[0]
    return res.status(201).json({
      ok: true,
      retardo: {
        id: Number(row.id), barberId: row.barber_id, attendanceDate: row.attendance_date,
        arrivalTime: row.arrival_time, lateMinutes: Number(row.late_minutes),
        deductionAmount: Number(row.deduction_amount), registeredBy: row.registered_by,
        registeredAt: row.registered_at,
      },
    })
  } catch (err) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    console.error('POST /api/admin/retardos error:', err.message)
    return res.status(500).json({ error: 'No se pudo guardar el retardo.' })
  } finally {
    client.release()
  }
})

router.put('/retardos/:id', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'ID de retardo inválido.' })
  const client = await pool.connect()
  let transactionOpen = false
  try {
    await client.query('BEGIN')
    transactionOpen = true
    const found = await client.query(
      `SELECT id,barber_id,attendance_date::text AS attendance_date,
              to_char(arrival_time,'HH24:MI') AS arrival_time,late_minutes,
              deduction_amount::float8 AS deduction_amount,registered_by,registered_at,
              voided_at,voided_by,void_reason,edit_history
       FROM retardos_barberos WHERE id=$1 FOR UPDATE`, [id]
    )
    if (!found.rows.length) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(404).json({ error: 'No se encontró ese retardo.' })
    }
    const previous = found.rows[0]
    if (previous.voided_at) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(409).json({ error: 'Ese retardo ya fue deshecho.' })
    }
    if (!canUndoRegisteredRecord(req.adminRol, previous.registered_by)) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(403).json({ error: 'Solo puedes corregir retardos que registraste tú.' })
    }
    const preview = calculateRetardoForDate(previous.barber_id, req.body?.arrivalTime, previous.attendance_date)
    if (!preview.ok) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(400).json({ error: preview.error })
    }
    if (!preview.eligible || preview.deductionAmount <= 0) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(422).json({ error: 'La hora corregida ya no genera retardo. Deshaz el registro para retirar el descuento.' })
    }
    const history = Array.isArray(previous.edit_history) ? previous.edit_history : []
    const edit = {
      editedAt: new Date().toISOString(),
      editedBy: req.adminRol,
      previous: {arrivalTime: previous.arrival_time, lateMinutes: Number(previous.late_minutes),
        deductionAmount: Number(previous.deduction_amount)},
    }
    const updated = await client.query(
      `UPDATE retardos_barberos
       SET arrival_time=$2::time,late_minutes=$3,deduction_amount=$4,
           edit_history=$5::jsonb
       WHERE id=$1 AND voided_at IS NULL
       RETURNING id,barber_id,attendance_date::text AS attendance_date,
                 to_char(arrival_time,'HH24:MI') AS arrival_time,late_minutes,
                 deduction_amount::float8 AS deduction_amount,registered_by,registered_at,
                 voided_at,voided_by,void_reason,edit_history`,
      [id,preview.arrivalTime,preview.lateMinutes,preview.deductionAmount,JSON.stringify([...history,edit])]
    )
    if (!updated.rows.length) throw new Error('El retardo cambió mientras se corregía.')
    await client.query('COMMIT')
    transactionOpen = false
    const row = updated.rows[0]
    return res.json({ok:true,retardo:{
      id:Number(row.id),barberId:row.barber_id,attendanceDate:row.attendance_date,
      arrivalTime:row.arrival_time,lateMinutes:Number(row.late_minutes),
      deductionAmount:Number(row.deduction_amount),registeredBy:row.registered_by,
      registeredAt:row.registered_at,voidedAt:null,voidedBy:null,voidReason:null,
      editHistory:Array.isArray(row.edit_history)?row.edit_history:[],
    }})
  } catch (err) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    console.error('PUT /api/admin/retardos/:id error:', err.message)
    return res.status(500).json({ error: 'No se pudo corregir el retardo.' })
  } finally {
    client.release()
  }
})

router.delete('/retardos/:id', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'ID de retardo inválido.' })
  const client = await pool.connect()
  let transactionOpen = false
  try {
    await client.query('BEGIN')
    transactionOpen = true
    const found = await client.query(
      `SELECT registered_by, voided_at FROM retardos_barberos WHERE id=$1 FOR UPDATE`, [id]
    )
    if (!found.rows.length) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(404).json({ error: 'No se encontró ese retardo.' })
    }
    const retardo = found.rows[0]
    if (retardo.voided_at) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(409).json({ error: 'Ese retardo ya fue deshecho.' })
    }
    if (!canUndoRegisteredRecord(req.adminRol, retardo.registered_by)) {
      await client.query('ROLLBACK'); transactionOpen = false
      return res.status(403).json({ error: 'Solo puedes deshacer retardos que registraste tú.' })
    }
    const reason = String(req.body?.reason || 'Registro deshecho desde el POS').trim().slice(0, 300)
    const updated = await client.query(
      `UPDATE retardos_barberos
       SET voided_at=now(), voided_by=$2, void_reason=$3
       WHERE id=$1 AND voided_at IS NULL
       RETURNING voided_at`,
      [id, req.adminRol, reason]
    )
    await client.query('COMMIT')
    transactionOpen = false
    return res.json({ ok: true, id, voidedBy: req.adminRol, voidedAt: new Date(updated.rows[0].voided_at).toISOString() })
  } catch (err) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    console.error('DELETE /api/admin/retardos/:id error:', err.message)
    return res.status(500).json({ error: 'No se pudo deshacer el retardo.' })
  } finally {
    client.release()
  }
})

router.get('/retardos', async (req, res) => {
  try {
    const conditions = []
    const params = []
    const from = String(req.query.from || '').trim()
    const to = String(req.query.to || '').trim()
    const barberId = String(req.query.barberId || '').trim()
    for (const value of [from, to]) {
      if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return res.status(400).json({ error: 'La fecha debe tener formato YYYY-MM-DD.' })
      }
    }
    if (from && to && from > to) return res.status(400).json({ error: 'El rango de fechas no es válido.' })
    if (from) { params.push(from); conditions.push(`attendance_date >= $${params.length}::date`) }
    if (to) { params.push(to); conditions.push(`attendance_date <= $${params.length}::date`) }
    if (barberId) {
      if (!BARBER_IDS.includes(barberId)) return res.status(400).json({ error: 'Barbero inválido.' })
      params.push(barberId); conditions.push(`barber_id = $${params.length}`)
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const result = await pool.query(
      `SELECT id, barber_id, attendance_date::text AS attendance_date,
              to_char(arrival_time,'HH24:MI') AS arrival_time, late_minutes,
              deduction_amount::float8 AS deduction_amount, registered_by, registered_at,
               voided_at, voided_by, void_reason, edit_history
       FROM retardos_barberos ${where}
       ORDER BY attendance_date DESC, registered_at DESC, id DESC`,
      params
    )
    return res.json({data:result.rows.map((row) => ({
      id:Number(row.id), barberId:row.barber_id, attendanceDate:row.attendance_date,
      arrivalTime:row.arrival_time, lateMinutes:Number(row.late_minutes),
      deductionAmount:Number(row.deduction_amount), registeredBy:row.registered_by,
      registeredAt:row.registered_at,
      voidedAt:row.voided_at ? new Date(row.voided_at).toISOString() : null,
      voidedBy:row.voided_by,
      voidReason:row.void_reason,
      editHistory:Array.isArray(row.edit_history)?row.edit_history:[],
    }))})
  } catch (err) {
    console.error('GET /api/admin/retardos error:', err.message)
    return res.status(500).json({ error: 'No se pudo consultar el historial de retardos.' })
  }
})

router.get('/financial-summary', async (req, res) => {
  if (!canViewFinancialSummary(req.adminRol)) {
    return res.status(403).json({ error: 'Solo administración puede consultar estas estadísticas.' })
  }

  const from = String(req.query.from || '').trim()
  const to = String(req.query.to || '').trim()
  if (from || to) {
    const isValidDate = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
      const parsed = new Date(`${value}T00:00:00Z`)
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    }
    if (!isValidDate(from) || !isValidDate(to) || from > to) {
      return res.status(400).json({ error: 'El rango debe incluir fechas válidas en formato YYYY-MM-DD.' })
    }
    if (req.adminRol !== 'admin') {
      return res.status(403).json({ error: 'Solo administración puede consultar estas estadísticas.' })
    }

    try {
      const [stateResult, tardyResult] = await Promise.all([
        pool.query('SELECT data FROM pos_state WHERE id = 1'),
        pool.query(`SELECT barber_id, attendance_date::text AS attendance_date,
                           deduction_amount::float8 AS deduction_amount
                    FROM retardos_barberos WHERE voided_at IS NULL`),
      ])
      const records = stateResult.rows[0]?.data ?? {}
      const retardos = tardyResult.rows.map((row) => ({
        barberId: row.barber_id,
        attendanceDate: row.attendance_date,
        deductionAmount: Number(row.deduction_amount),
      }))
      const summary = calculateFinancialSummary(records, retardos, from, to)
      const daily = req.query.daily === 'true'
        ? calculateDailyFinancialBreakdownForRange(records, retardos, from, to)
        : undefined
      return res.json({ from, to, summary, ...(daily ? { daily } : {}) })
    } catch (err) {
      console.error('GET /api/admin/financial-summary range error:', err.message)
      return res.status(500).json({ error: 'No se pudieron calcular las estadísticas financieras del rango.' })
    }
  }

  const date = String(req.query.date || '').trim()
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    return res.status(400).json({ error: 'La fecha debe tener formato YYYY-MM-DD.' })
  }

  try {
    const [stateResult, tardyResult] = await Promise.all([
      pool.query('SELECT data FROM pos_state WHERE id = 1'),
       pool.query(`SELECT barber_id, attendance_date::text AS attendance_date,
                          deduction_amount::float8 AS deduction_amount
                  FROM retardos_barberos WHERE voided_at IS NULL`),
    ])
    const records = stateResult.rows[0]?.data ?? {}
    const retardos = tardyResult.rows.map((row) => ({
      barberId: row.barber_id,
      attendanceDate: row.attendance_date,
      deductionAmount: Number(row.deduction_amount),
    }))
    const periods = calculateFinancialPeriods(records, retardos, date)
    if (req.adminRol === 'gerente') {
      return res.json({date, barberEarnings:dailyBarberPayoutsForGerente(periods.day)})
    }
    const daily = req.adminRol === 'admin' && req.query.daily === 'true'
      ? calculateDailyFinancialBreakdown(records, retardos, date.slice(0, 7))
      : undefined
    return res.json({ date, ...periods, ...(daily ? {daily} : {}) })
  } catch (err) {
    console.error('GET /api/admin/financial-summary error:', err.message)
    return res.status(500).json({ error: 'No se pudieron calcular las estadísticas financieras.' })
  }
})

app.use('/api/admin', router)

let noShowSweepRunning = false
async function sweepDueNoShows() {
  if (noShowSweepRunning) return
  noShowSweepRunning = true
  try {
    const activation = await pool.query('SELECT enabled_at FROM auto_inasistencia_config WHERE id=1')
    if (!activation.rows.length) return
    const correctionCutoff = new Date(new Date(activation.rows[0].enabled_at).getTime() - 2 * 60 * 60 * 1000).toISOString()
    const candidates = await clientesPool.query(
      `SELECT c.id::text AS id, c.status_cita, c.inicio
       FROM citas c
       WHERE c.inicio <= now() - INTERVAL '2 hours'
          AND c.status_cita IN ('pendiente','finalizada')
          AND c.inicio >= now() - INTERVAL '30 days'
           AND (c.inicio >= $1::timestamptz OR
               (c.status_cita='finalizada' AND
                (c.inicio AT TIME ZONE 'America/Mexico_City')::date =
                (now() AT TIME ZONE 'America/Mexico_City')::date))
         ORDER BY CASE WHEN c.status_cita = 'pendiente' THEN 0 ELSE 1 END, c.inicio
        LIMIT 100`,
       [correctionCutoff]
    )
    if (!candidates.rows.length) return

    const excludedResult = await pool.query(
      `SELECT cita_id::text AS cita_id
       FROM auto_inasistencia_notificaciones
       WHERE no_show_policy_version=3 AND cancelled_at IS NOT NULL`
    )
    const excludedBackfillIds = new Set(excludedResult.rows.map((row) => row.cita_id))

    const ids = candidates.rows.filter((row) => !excludedBackfillIds.has(row.id)).map((row) => row.id)
    if (!ids.length) return
    const visits = await pool.query(
      `SELECT appointment_id::text AS appointment_id,
              TRUE AS has_any_visit,
              BOOL_OR(voided_at IS NULL) AS has_active_visit,
              BOOL_OR(voided_at IS NOT NULL AND COALESCE(void_reason,'') <> 'Caja reiniciada por admin') AS has_voided_visit
       FROM pos_visits
       WHERE appointment_id=ANY($1::bigint[])
       GROUP BY appointment_id`,
      [ids]
    )
    const visitsByAppointment = new Map(visits.rows.map((row) => [row.appointment_id, row]))
    for (const candidate of candidates.rows) {
      if (excludedBackfillIds.has(candidate.id)) continue
      const visitState = visitsByAppointment.get(candidate.id)
      const withinCutover = new Date(candidate.inicio).getTime() >= Date.parse(correctionCutoff)
      const explicitlyUndoneToday = candidate.status_cita === 'finalizada' && visitState?.has_voided_visit
        && isSameMexicoDay(candidate.inicio)
      if (!shouldProcessNoShowCandidate({
        status: candidate.status_cita,
        hasActiveVisit: Boolean(visitState?.has_active_visit),
        hasAnyVisit: Boolean(visitState?.has_any_visit),
        hasVoidedVisit: Boolean(visitState?.has_voided_visit),
        withinCutover: Boolean(withinCutover),
        explicitlyUndoneToday: Boolean(explicitlyUndoneToday),
       })) continue
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 15000)
        let response
        try {
          response = await fetch(`http://127.0.0.1:${PORT}/api/admin/citas/${candidate.id}/inasistencia`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-umbra-pin': ADMIN_PIN,
              'x-umbra-auto-no-show': NOTIFY_TOKEN,
            },
            body: JSON.stringify({ automatic: true }),
            signal: controller.signal,
          })
        } finally {
          clearTimeout(timeout)
        }
        if (response.ok) console.log('Inasistencia automática registrada para cita', candidate.id)
        else if (response.status !== 409) console.error('No se pudo procesar inasistencia automática:', candidate.id, response.status)
      } catch (err) {
        console.error('Error al procesar inasistencia automática:', candidate.id, err.message)
      }
    }
  } catch (err) {
    console.error('Error en barrido automático de inasistencias:', err.message)
  } finally {
    noShowSweepRunning = false
  }
}

if (process.env.NODE_ENV !== 'test') {
  initDb()
    .then(() => {
    const server = app.listen(PORT, () => console.log(`API escuchando en puerto ${PORT}`))
    const firstSweep = setTimeout(() => {
      void sweepDueNoShows()
      void flushNoShowNotificationQueue()
      void flushNoShowCalendarColorQueue()
      if (stripePaymentService.enabled()) {
        void stripePaymentService.processPaymentOutbox()
          .catch((error) => console.error('Error al procesar acciones Stripe pendientes:', error.message))
      }
    }, 5000)
    firstSweep.unref?.()
    const noShowTimer = setInterval(() => {
      void sweepDueNoShows()
    }, 1000)
    const noShowQueueTimer = setInterval(() => {
      void flushNoShowNotificationQueue()
      void flushNoShowCalendarColorQueue()
    }, 10000)
    const stripeOutboxTimer = setInterval(() => {
      if (!stripePaymentService.enabled()) return
      void stripePaymentService.processPaymentOutbox()
        .catch((error) => console.error('Error al procesar acciones Stripe pendientes:', error.message))
    }, 10000)
    noShowTimer.unref?.()
    noShowQueueTimer.unref?.()
    stripeOutboxTimer.unref?.()

    const shutdown = () => {
      console.log('Cerrando servidor...')
      clearTimeout(firstSweep)
      clearInterval(noShowTimer)
      clearInterval(noShowQueueTimer)
      clearInterval(stripeOutboxTimer)
      server.close(() => {
        Promise.all([pool.end(), clientesPool.end()]).then(() => process.exit(0)).catch(() => process.exit(0))
      })
      setTimeout(() => process.exit(0), 8000)
    }
    process.on('SIGTERM', shutdown)
    process.on('SIGINT', shutdown)
  })
    .catch((err) => {
      console.error('No se pudo inicializar la base de datos:', err.message)
      process.exit(1)
    })
}

export { app, clientesPool, pool, router }
