import crypto from 'node:crypto'

export const STRIPE_PAYMENT_PURPOSE = Object.freeze({
  SHORT_NOTICE_BOOKING: 'short_notice_booking',
  NO_SHOW_UNLOCK: 'automatic_no_show_unlock',
})

export const NO_SHOW_UNLOCK_AMOUNT_MXN = 200
export const SHORT_NOTICE_MINUTES = 30
export const HAIRCUT_PRICE_CHANGE_DATE = '2026-12-01'
export const MX_TIME_ZONE = 'America/Mexico_City'

const SUPPORTED_WEBHOOK_EVENTS = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
])

export class StripePaymentsDisabledError extends Error {
  constructor() {
    super('Los pagos Stripe están deshabilitados o falta configuración live.')
    this.name = 'StripePaymentsDisabledError'
  }
}

export class StripeWebhookSignatureError extends Error {
  constructor() {
    super('La firma del webhook Stripe no es válida.')
    this.name = 'StripeWebhookSignatureError'
  }
}

export class StripePaymentInputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'StripePaymentInputError'
    this.status = status
  }
}

export function stripePaymentsEnabled(env = process.env) {
  return env.STRIPE_PAYMENTS_ENABLED === 'true'
    && /^sk_live_/.test(String(env.STRIPE_SECRET_KEY || ''))
    && /^whsec_/.test(String(env.STRIPE_WEBHOOK_SECRET || ''))
    && String(env.STRIPE_PAYMENT_API_TOKEN || '').length >= 24
    && /^https?:\/\//.test(String(env.STRIPE_PAYMENT_ACTIONS_URL || ''))
    && String(env.STRIPE_PAYMENT_ACTIONS_TOKEN || '').length >= 24
    && env.STRIPE_PAYMENT_SCHEMA_READY === 'true'
}

function dateKeyInMexico(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) throw new StripePaymentInputError('La fecha de la cita no es válida.')
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MX_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type) => parts.find((part) => part.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function parseMexicoAppointmentStart(value) {
  if (value instanceof Date) return new Date(value)
  const raw = String(value || '').trim()
  const local = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?$/)
  const normalized = local
    ? `${local[1]}T${local[2]}:${local[3] || '00'}-06:00`
    : raw
  return new Date(normalized)
}

export function haircutPriceForAppointment(appointmentStart) {
  return dateKeyInMexico(parseMexicoAppointmentStart(appointmentStart)) >= HAIRCUT_PRICE_CHANGE_DATE ? 180 : 150
}

export function normalizeStripePhone(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) {
    throw new StripePaymentInputError('El teléfono del cliente no es válido.')
  }
  return digits
}

export function validateShortNoticeAppointment(appointmentStart, now = new Date()) {
  const start = new Date(appointmentStart)
  const current = new Date(now)
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(current.getTime())) {
    return { ok: false, reason: 'invalid_date' }
  }
  const leadMinutes = (start.getTime() - current.getTime()) / 60000
  if (leadMinutes <= 0) return { ok: false, reason: 'appointment_not_future' }
  if (leadMinutes >= SHORT_NOTICE_MINUTES) return { ok: false, reason: 'ordinary_booking_required' }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: MX_TIME_ZONE,
    weekday: 'short',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(start)
  const part = (type) => parts.find((value) => value.type === type)?.value || ''
  const weekday = part('weekday')
  const hour = Number(part('hour'))
  const minute = Number(part('minute'))
  if (weekday === 'Sun' || weekday === 'Sat') return { ok: false, reason: 'closed_day' }
  if (hour < 9 || hour > 17 || (hour === 17 && minute > 40)) return { ok: false, reason: 'outside_business_hours' }
  if (![0, 20, 40].includes(minute)) return { ok: false, reason: 'invalid_slot_increment' }
  return { ok: true, leadMinutes, priceMxn: haircutPriceForAppointment(start) }
}

export function isAutomaticNoShowUnlockEligible({ estado, inasistencias, lastAction, lastAdminUser }) {
  return estado === 'baneado'
    && Number(inasistencias) === 2
    && lastAction === 'ban'
    && lastAdminUser === 'auto:inasistencia'
}

export function stripePaymentMetadata({ id, purpose, customerPhone, customerName, appointmentStart, amountMxn }) {
  const metadata = {
    payment_request_id: String(id),
    purpose: String(purpose),
    customer_phone: normalizeStripePhone(customerPhone),
    amount_mxn: String(amountMxn),
    currency: 'mxn',
  }
  if (customerName) metadata.customer_name = String(customerName).trim().slice(0, 100)
  if (appointmentStart) {
    metadata.appointment_start = new Date(appointmentStart).toISOString()
    metadata.appointment_date_mx = dateKeyInMexico(appointmentStart)
  }
  return metadata
}

export function buildStripePaymentLinkForm(payment) {
  if (!payment?.id || !payment?.purpose || !payment?.customerPhone) {
    throw new StripePaymentInputError('Faltan datos para crear el enlace de pago.')
  }
  const purpose = String(payment.purpose)
  if (![...Object.values(STRIPE_PAYMENT_PURPOSE)].includes(purpose)) {
    throw new StripePaymentInputError('El propósito del pago no está permitido.')
  }
  const amountMxn = Number(payment.amountMxn)
  if (!Number.isInteger(amountMxn) || amountMxn <= 0) {
    throw new StripePaymentInputError('El monto del pago no es válido.')
  }
  if (purpose === STRIPE_PAYMENT_PURPOSE.NO_SHOW_UNLOCK && amountMxn !== NO_SHOW_UNLOCK_AMOUNT_MXN) {
    throw new StripePaymentInputError('El desbloqueo por inasistencias tiene un precio fijo de $200 MXN.')
  }
  if (purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING) {
    if (!payment.appointmentStart
        || amountMxn !== haircutPriceForAppointment(payment.appointmentStart)) {
      throw new StripePaymentInputError('El monto del corte debe corresponder al precio vigente en la fecha de cita.')
    }
  }
  const metadata = stripePaymentMetadata({
    id: payment.id,
    purpose,
    customerPhone: payment.customerPhone,
    customerName: payment.customerName,
    appointmentStart: payment.appointmentStart,
    amountMxn,
  })
  const description = purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING
    ? `Corte UMBRA para ${metadata.appointment_date_mx}`
    : 'Desbloqueo por dos inasistencias automáticas'
  const form = new URLSearchParams()
  form.set('line_items[0][price_data][currency]', 'mxn')
  form.set('line_items[0][price_data][unit_amount]', String(amountMxn * 100))
  form.set('line_items[0][price_data][product_data][name]',
    purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING ? 'Cita de corte UMBRA' : 'Desbloqueo automático UMBRA')
  form.set('line_items[0][price_data][product_data][description]', description)
  form.set('line_items[0][quantity]', '1')
  form.set('restrictions[completed_sessions][limit]', '1')
  form.set('phone_number_collection[enabled]', 'true')
  form.set('after_completion[type]', 'hosted_confirmation')
  for (const [key, value] of Object.entries(metadata)) {
    form.set(`metadata[${key}]`, value)
    form.set(`payment_intent_data[metadata][${key}]`, value)
  }
  return form
}

export function stripeIdempotencyKey(paymentId) {
  return `umbra_${crypto.createHash('sha256').update(String(paymentId)).digest('hex')}`
}

export function stripeActionIdempotencyKey(paymentId, action) {
  return `umbra_action_${crypto.createHash('sha256').update(`${paymentId}:${action}`).digest('hex')}`
}

export function verifyStripeWebhookSignature(rawBody, signatureHeader, secret, {
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
} = {}) {
  if (!Buffer.isBuffer(rawBody) || !secret || typeof signatureHeader !== 'string') return false
  const fields = signatureHeader.split(',').map((part) => part.trim().split('=', 2))
  const timestampText = fields.find(([key]) => key === 't')?.[1]
  const timestamp = Number(timestampText)
  if (!Number.isInteger(timestamp) || Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false
  const signatures = fields.filter(([key]) => key === 'v1').map(([, value]) => value)
  if (!signatures.length) return false
  const expected = crypto.createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest()
  return signatures.some((signature) => {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false
    const received = Buffer.from(signature, 'hex')
    return received.length === expected.length && crypto.timingSafeEqual(received, expected)
  })
}

export function classifyStripeCheckoutEvent(event) {
  if (!event?.id || !SUPPORTED_WEBHOOK_EVENTS.has(event.type)) return { action: 'ignore' }
  const session = event.data?.object
  if (!session || typeof session !== 'object') return { action: 'ignore' }
  if (event.type === 'checkout.session.async_payment_failed' || event.type === 'checkout.session.expired') {
    return { action: 'failed', session }
  }
  if (event.type === 'checkout.session.completed' && session.payment_status !== 'paid') {
    return { action: 'pending', session }
  }
  if (session.payment_status !== 'paid') return { action: 'pending', session }
  return { action: 'settle', session }
}

export function planStripePaymentTransition(currentStatus, eventAction) {
  if (!['pending', 'failed', 'settle'].includes(eventAction)) return { action: 'ignore' }
  if (currentStatus !== 'pending') {
    return { action: 'duplicate', status: currentStatus }
  }
  return { action: eventAction, status: currentStatus }
}

export function planVerifiedPaymentSettlement({ payment, session, slotAvailable, unlockEligible }) {
  if (!payment || !session || session.payment_status !== 'paid') {
    return { status: 'pending', action: null }
  }
  const metadata = session.metadata || {}
  if ((metadata.payment_request_id && metadata.payment_request_id !== String(payment.id))
      || (metadata.purpose && metadata.purpose !== payment.purpose)
      || (metadata.amount_mxn && Number(metadata.amount_mxn) !== Number(payment.amount_mxn))) {
    return { status: 'paid_mismatch', action: 'refund_payment' }
  }
  if (Number(session.amount_total) !== Number(payment.amount_mxn) * 100
      || String(session.currency || '').toLowerCase() !== 'mxn') {
    return { status: 'paid_mismatch', action: 'refund_payment' }
  }
  if (payment.purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING) {
    return slotAvailable
      ? { status: 'paid_pending_calendar', action: 'create_calendar_event_and_confirm' }
      : { status: 'paid_slot_unavailable', action: 'refund_payment' }
  }
  if (payment.purpose === STRIPE_PAYMENT_PURPOSE.NO_SHOW_UNLOCK) {
    return unlockEligible
      ? { status: 'unlocked', action: 'send_unlock_confirmation' }
      : { status: 'paid_ineligible', action: 'refund_payment' }
  }
  return { status: 'paid_mismatch', action: 'refund_payment' }
}

function queuePaymentAction(client, paymentId, action, payload) {
  return client.query(
    `INSERT INTO stripe_payment_outbox (payment_request_id, action, payload)
     VALUES ($1,$2,$3::jsonb)
     ON CONFLICT (payment_request_id,action) DO NOTHING`,
    [paymentId, action, JSON.stringify(payload)]
  )
}

async function createStripeLink({ payment, secretKey, fetchImpl }) {
  const response = await fetchImpl('https://api.stripe.com/v1/payment_links', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': stripeIdempotencyKey(payment.idempotency_key),
      'Stripe-Version': '2025-07-30.basil',
    },
    body: buildStripePaymentLinkForm(payment),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !result.id || !result.url) {
    throw new Error(`Stripe no pudo crear el enlace (${response.status}).`)
  }
  return result
}

export function createStripePaymentService({
  clientesPool,
  env = process.env,
  fetchImpl = globalThis.fetch,
  clock = () => new Date(),
}) {
  const enabled = () => stripePaymentsEnabled(env)

  async function createPaymentLink(input, requestIdempotencyKey) {
    if (!enabled()) throw new StripePaymentsDisabledError()
    if (!clientesPool) throw new Error('Falta el repositorio de clientes.')
    if (!fetchImpl) throw new Error('Este entorno no tiene un cliente HTTP disponible.')
    if (String(requestIdempotencyKey || '').trim().length < 8) {
      throw new StripePaymentInputError('Se requiere una llave de idempotencia para el pago.')
    }

    const purpose = String(input?.purpose || '')
    if (![...Object.values(STRIPE_PAYMENT_PURPOSE)].includes(purpose)) {
      throw new StripePaymentInputError('El propósito del pago no está permitido.')
    }
    const phoneDigits = normalizeStripePhone(input?.customerPhone || input?.telefono)
    let appointmentStart = null
    let amountMxn = NO_SHOW_UNLOCK_AMOUNT_MXN
    if (purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING) {
      appointmentStart = parseMexicoAppointmentStart(input?.appointmentStart || input?.Fecha)
      if (!Number.isFinite(appointmentStart.getTime())) {
        throw new StripePaymentInputError('La fecha y hora de la cita no son válidas.')
      }
      const lead = validateShortNoticeAppointment(appointmentStart, clock())
      if (!lead.ok) {
        const status = lead.reason === 'ordinary_booking_required' ? 409 : 400
        throw new StripePaymentInputError(`El horario no es elegible para pago corto (${lead.reason}).`, status)
      }
      amountMxn = lead.priceMxn
    }

    const idempotencyHash = crypto.createHash('sha256').update(String(requestIdempotencyKey)).digest('hex')
    const client = await clientesPool.connect()
    let payment
    try {
      await client.query('BEGIN')
      const duplicate = await client.query(
        `SELECT id, purpose, customer_phone, customer_name, appointment_start,
                amount_mxn, currency, status, idempotency_key,
                stripe_payment_link_id, stripe_payment_url
         FROM stripe_payment_requests
         WHERE idempotency_key=$1
         FOR UPDATE`,
        [idempotencyHash]
      )
      const existing = duplicate.rows[0]
      if (existing) {
        const sameCustomer = normalizeStripePhone(existing.customer_phone).slice(-10) === phoneDigits.slice(-10)
        const sameAppointment = purpose !== STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING
          || (existing.appointment_start
            && new Date(existing.appointment_start).getTime() === appointmentStart.getTime())
        if (existing.purpose !== purpose || !sameCustomer || !sameAppointment
            || Number(existing.amount_mxn) !== amountMxn) {
          throw new StripePaymentInputError('La llave de idempotencia ya se usó para otra solicitud de pago.', 409)
        }
      }
      if (duplicate.rows[0]?.stripe_payment_url) {
        await client.query('COMMIT')
        return {
          paymentRequestId: duplicate.rows[0].id,
          paymentUrl: duplicate.rows[0].stripe_payment_url,
          amountMxn: Number(duplicate.rows[0].amount_mxn),
          currency: 'mxn',
          status: duplicate.rows[0].status,
        }
      }
      if (duplicate.rows[0] && !['pending', 'failed'].includes(duplicate.rows[0].status)) {
        throw new StripePaymentInputError('Esta solicitud de pago ya fue procesada.', 409)
      }

      const customerResult = await client.query(
        `SELECT telefono, nombre, estado, inasistencias
         FROM usuarios_chatbot
         WHERE RIGHT(regexp_replace(telefono,'\\D','','g'),10)=RIGHT($1,10)
         ORDER BY CASE WHEN regexp_replace(telefono,'\\D','','g')=$1 THEN 0 ELSE 1 END
         LIMIT 2
         FOR UPDATE`,
        [phoneDigits]
      )
      if (customerResult.rows.length !== 1) {
        throw new StripePaymentInputError('No se pudo identificar una sola cuenta para este teléfono.', 404)
      }
      const customer = customerResult.rows[0]
      if (purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING) {
        if (customer.estado === 'baneado') {
          throw new StripePaymentInputError('La cuenta no es elegible para agendar.', 403)
        }
        const occupied = await client.query(
          `SELECT EXISTS (
             SELECT 1 FROM citas
             WHERE status_cita='pendiente'
               AND tstzrange(inicio,fin,'[)') && tstzrange($1::timestamptz,$1::timestamptz+interval '20 minutes','[)')
           ) AS occupied`,
          [appointmentStart.toISOString()]
        )
        if (occupied.rows[0]?.occupied) {
          throw new StripePaymentInputError('Ese horario ya está ocupado.', 409)
        }
      } else {
        const lastBan = await client.query(
          `SELECT accion, admin_user
           FROM ban_historial
           WHERE cliente_telefono=$1
           ORDER BY created_at DESC,id DESC
           LIMIT 1
           FOR UPDATE`,
          [customer.telefono]
        )
        if (!isAutomaticNoShowUnlockEligible({
          estado: customer.estado,
          inasistencias: customer.inasistencias,
          lastAction: lastBan.rows[0]?.accion,
          lastAdminUser: lastBan.rows[0]?.admin_user,
        })) {
          throw new StripePaymentInputError('El desbloqueo pagado solo aplica al bloqueo automático por dos inasistencias.', 403)
        }
      }

      if (duplicate.rows[0]) {
        payment = duplicate.rows[0]
        await client.query(
          `UPDATE stripe_payment_requests
           SET status='pending', last_error=NULL, updated_at=now()
           WHERE id=$1`,
          [payment.id]
        )
      } else {
        const inserted = await client.query(
          `INSERT INTO stripe_payment_requests
             (purpose, customer_phone, customer_name, appointment_start, amount_mxn,
              currency, status, idempotency_key, metadata)
           VALUES ($1,$2,$3,$4,$5,'mxn','pending',$6,$7::jsonb)
           RETURNING id, purpose, customer_phone, customer_name, appointment_start,
                     amount_mxn, currency, status, idempotency_key`,
          [
            purpose, customer.telefono, customer.nombre || input?.customerName || null,
            appointmentStart?.toISOString() || null, amountMxn, idempotencyHash,
            JSON.stringify({ origin: 'internal_stripe_payment_link' }),
          ]
        )
        payment = inserted.rows[0]
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }

    try {
      const link = await createStripeLink({
        payment: {
          ...payment,
          idempotency_key: payment.idempotency_key,
          customerPhone: payment.customer_phone,
          customerName: payment.customer_name,
          appointmentStart: payment.appointment_start,
          amountMxn: Number(payment.amount_mxn),
        },
        secretKey: env.STRIPE_SECRET_KEY,
        fetchImpl,
      })
      await clientesPool.query(
        `UPDATE stripe_payment_requests
         SET stripe_payment_link_id=$2, stripe_payment_url=$3, updated_at=now()
         WHERE id=$1`,
        [payment.id, link.id, link.url]
      )
      return {
        paymentRequestId: payment.id,
        paymentUrl: link.url,
        amountMxn: Number(payment.amount_mxn),
        currency: 'mxn',
        status: 'pending',
      }
    } catch (error) {
      await clientesPool.query(
        `UPDATE stripe_payment_requests
         SET status='failed', last_error=$2, updated_at=now()
         WHERE id=$1 AND status='pending'`,
        [payment.id, String(error.message || 'Stripe error').slice(0, 240)]
      ).catch(() => {})
      throw error
    }
  }

  async function handleWebhook(rawBody, signatureHeader) {
    if (!enabled()) throw new StripePaymentsDisabledError()
    if (!verifyStripeWebhookSignature(rawBody, signatureHeader, env.STRIPE_WEBHOOK_SECRET)) {
      throw new StripeWebhookSignatureError()
    }
    let event
    try {
      event = JSON.parse(rawBody.toString('utf8'))
    } catch {
      throw new StripePaymentInputError('El webhook Stripe no contiene JSON válido.')
    }
    const classified = classifyStripeCheckoutEvent(event)
    if (classified.action === 'ignore') return { received: true, ignored: true }
    const session = classified.session
    const paymentLinkId = typeof session.payment_link === 'string'
      ? session.payment_link : session.payment_link?.id
    if (!paymentLinkId) return { received: true, ignored: true }

    const client = await clientesPool.connect()
    try {
      await client.query('BEGIN')
      const eventInsert = await client.query(
        `INSERT INTO stripe_webhook_events (stripe_event_id, event_type, status)
         VALUES ($1,$2,'processing')
         ON CONFLICT (stripe_event_id) DO NOTHING
         RETURNING stripe_event_id`,
        [event.id, event.type]
      )
      if (!eventInsert.rows.length) {
        await client.query('COMMIT')
        return { received: true, duplicate: true }
      }
      const paymentResult = await client.query(
        `SELECT * FROM stripe_payment_requests
         WHERE stripe_payment_link_id=$1
         FOR UPDATE`,
        [paymentLinkId]
      )
      const payment = paymentResult.rows[0]
      if (!payment) {
        await client.query(
          `UPDATE stripe_webhook_events SET status='ignored', processed_at=now()
           WHERE stripe_event_id=$1`,
          [event.id]
        )
        await client.query('COMMIT')
        return { received: true, ignored: true }
      }

      const transition = planStripePaymentTransition(payment.status, classified.action)
      if (transition.action === 'duplicate') {
        await client.query(
          `UPDATE stripe_webhook_events SET status='processed', payment_request_id=$2, processed_at=now()
           WHERE stripe_event_id=$1`,
          [event.id, payment.id]
        )
        await client.query('COMMIT')
        return { received: true, duplicate: true, status: transition.status }
      }

      const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent : session.payment_intent?.id || null
      if (classified.action === 'failed') {
        await client.query(
          `UPDATE stripe_payment_requests
           SET status='failed', stripe_checkout_session_id=$2,
               stripe_payment_intent_id=COALESCE($3,stripe_payment_intent_id),
               updated_at=now()
           WHERE id=$1 AND status='pending'`,
          [payment.id, session.id || null, paymentIntentId]
        )
        await client.query(
          `UPDATE stripe_webhook_events SET status='processed', payment_request_id=$2, processed_at=now()
           WHERE stripe_event_id=$1`,
          [event.id, payment.id]
        )
        await client.query('COMMIT')
        return { received: true, status: 'failed' }
      }
      if (classified.action === 'pending') {
        await client.query(
          `UPDATE stripe_payment_requests
           SET stripe_checkout_session_id=COALESCE($2,stripe_checkout_session_id),
               stripe_payment_intent_id=COALESCE($3,stripe_payment_intent_id),
               updated_at=now()
           WHERE id=$1 AND status='pending'`,
          [payment.id, session.id || null, paymentIntentId]
        )
        await client.query(
          `UPDATE stripe_webhook_events SET status='processed', payment_request_id=$2, processed_at=now()
           WHERE stripe_event_id=$1`,
          [event.id, payment.id]
        )
        await client.query('COMMIT')
        return { received: true, status: 'pending' }
      }
      let slotAvailable = false
      let unlockEligible = false
      let customer = null
      if (payment.purpose === STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING) {
        await client.query(
          `SELECT pg_advisory_xact_lock(
             hashtext('BOOKING_DAY:' || to_char($1::timestamptz AT TIME ZONE 'America/Mexico_City','YYYY-MM-DD'))::bigint
           )`,
          [payment.appointment_start]
        )
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtext('BOOKING_CUSTOMER:' || $1)::bigint)`,
          [payment.customer_phone]
        )
        await client.query(
          `SELECT pg_advisory_xact_lock(
             hashtext('SLOT:' || to_char($1::timestamptz AT TIME ZONE 'America/Mexico_City','YYYY-MM-DD HH24:MI'))::bigint
           )`,
          [payment.appointment_start]
        )
        const customerResult = await client.query(
          `SELECT telefono, nombre, estado
           FROM usuarios_chatbot
           WHERE telefono=$1
           FOR UPDATE`,
          [payment.customer_phone]
        )
        customer = customerResult.rows[0]
        const slot = await client.query(
          `SELECT
             clock_timestamp() < $1::timestamptz AS future,
             NOT EXISTS (
               SELECT 1 FROM citas
               WHERE status_cita='pendiente'
                 AND tstzrange(inicio,fin,'[)') && tstzrange($1::timestamptz,$1::timestamptz+interval '20 minutes','[)')
             ) AS free`,
          [payment.appointment_start]
        )
        slotAvailable = Boolean(customer && customer.estado !== 'baneado'
          && slot.rows[0]?.future && slot.rows[0]?.free)
      } else if (payment.purpose === STRIPE_PAYMENT_PURPOSE.NO_SHOW_UNLOCK) {
        const customerResult = await client.query(
          `SELECT telefono, nombre, estado, inasistencias
           FROM usuarios_chatbot
           WHERE telefono=$1
           FOR UPDATE`,
          [payment.customer_phone]
        )
        customer = customerResult.rows[0]
        const lastBan = await client.query(
          `SELECT accion, admin_user FROM ban_historial
           WHERE cliente_telefono=$1
           ORDER BY created_at DESC,id DESC
           LIMIT 1 FOR UPDATE`,
          [payment.customer_phone]
        )
        unlockEligible = Boolean(customer && isAutomaticNoShowUnlockEligible({
          estado: customer.estado,
          inasistencias: customer.inasistencias,
          lastAction: lastBan.rows[0]?.accion,
          lastAdminUser: lastBan.rows[0]?.admin_user,
        }))
      }

      const plan = planVerifiedPaymentSettlement({
        payment,
        session,
        slotAvailable,
        unlockEligible,
      })
      let appointmentId = null
      if (plan.status === 'paid_pending_calendar') {
        const appointment = await client.query(
          `INSERT INTO citas
             (cliente_telefono,inicio,fin,status_cita,fecha_creacion,ultima_actualizacion,
              estado_recordatorio,source)
           VALUES ($1,$2,$2::timestamptz+interval '20 minutes','pendiente',now(),now(),
                   'pendiente','stripe_short_notice')
           RETURNING id`,
          [payment.customer_phone, payment.appointment_start]
        )
        appointmentId = appointment.rows[0]?.id || null
        await queuePaymentAction(client, payment.id, plan.action, {
          paymentRequestId: payment.id,
          appointmentId,
          customerPhone: payment.customer_phone,
          customerName: customer?.nombre || payment.customer_name || '',
          appointmentStart: payment.appointment_start,
          amountMxn: Number(payment.amount_mxn),
          paymentIntentId,
        })
      } else if (plan.status === 'unlocked') {
        await client.query(
          `UPDATE usuarios_chatbot
           SET inasistencias=1, estado='activo', fecha_actualizacion=now()
           WHERE telefono=$1`,
          [payment.customer_phone]
        )
        await client.query(
          `INSERT INTO ban_historial (cliente_telefono,accion,motivo,admin_user)
           VALUES ($1,'unban',$2,'stripe:no_show_unlock')`,
          [payment.customer_phone, `Desbloqueo automático tras pago Stripe de $${NO_SHOW_UNLOCK_AMOUNT_MXN} MXN.`]
        )
        await client.query(
          `INSERT INTO admin_audit (admin_user,accion,cliente_telefono,detalle)
           VALUES ('stripe','desbloqueo_pagado_inasistencias',$1,$2::jsonb)`,
          [payment.customer_phone, JSON.stringify({
            paymentRequestId: payment.id,
            inasistenciasAntes: 2,
            inasistenciasDespues: 1,
            amountMxn: NO_SHOW_UNLOCK_AMOUNT_MXN,
          })]
        )
        await queuePaymentAction(client, payment.id, plan.action, {
          paymentRequestId: payment.id,
          customerPhone: payment.customer_phone,
          customerName: customer?.nombre || payment.customer_name || '',
          inasistencias: 1,
        })
      } else if (plan.action === 'refund_payment') {
        await queuePaymentAction(client, payment.id, plan.action, {
          paymentRequestId: payment.id,
          paymentIntentId,
          reason: plan.status,
          amountMxn: Number(payment.amount_mxn),
        })
      }

      await client.query(
        `UPDATE stripe_payment_requests
         SET status=$2, stripe_checkout_session_id=$3,
             stripe_payment_intent_id=COALESCE($4,stripe_payment_intent_id),
             appointment_id=$5, paid_at=now(), updated_at=now()
         WHERE id=$1`,
        [payment.id, plan.status, session.id || null, paymentIntentId, appointmentId]
      )
      await client.query(
        `UPDATE stripe_webhook_events SET status='processed', payment_request_id=$2, processed_at=now()
         WHERE stripe_event_id=$1`,
        [event.id, payment.id]
      )
      await client.query('COMMIT')
      return {
        received: true,
        status: plan.status,
        appointmentId: appointmentId ? String(appointmentId) : null,
        postAction: plan.action,
      }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  let outboxRunning = false
  async function processPaymentOutbox({ limit = 10 } = {}) {
    if (!enabled() || outboxRunning) return { processed: 0, disabled: !enabled() }
    outboxRunning = true
    let processed = 0
    try {
      const claimed = await clientesPool.query(
        `WITH next_actions AS (
           SELECT id
           FROM stripe_payment_outbox
           WHERE (status IN ('pending','failed') AND next_attempt_at <= now())
              OR (status='processing' AND claimed_at < now() - interval '5 minutes')
           ORDER BY created_at,id
           FOR UPDATE SKIP LOCKED
           LIMIT $1
         )
         UPDATE stripe_payment_outbox o
         SET status='processing', attempt_count=attempt_count+1,
             claimed_at=now(), last_error=NULL
         FROM next_actions n
         WHERE o.id=n.id
         RETURNING o.id,o.payment_request_id,o.action,o.payload`,
        [Math.max(1, Math.min(50, Number(limit) || 10))]
      )
      for (const row of claimed.rows) {
        const payload = row.payload || {}
        const idempotencyKey = stripeActionIdempotencyKey(row.payment_request_id, row.action)
        try {
          if (row.action === 'refund_payment') {
            const paymentIntentId = String(payload.paymentIntentId || '')
            if (!paymentIntentId) throw new Error('No hay PaymentIntent para devolver el pago.')
            const response = await fetchImpl('https://api.stripe.com/v1/refunds', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
                'Content-Type': 'application/x-www-form-urlencoded',
                'Idempotency-Key': idempotencyKey,
                'Stripe-Version': '2025-07-30.basil',
              },
              body: new URLSearchParams({ payment_intent: paymentIntentId }),
            })
            const refund = await response.json().catch(() => ({}))
            if (!response.ok || !refund.id) {
              throw new Error(`Stripe no pudo devolver el pago (${response.status}).`)
            }
            await clientesPool.query(
              `UPDATE stripe_payment_requests
               SET status='refunded', stripe_refund_id=$2, updated_at=now()
               WHERE id=$1
                 AND status IN ('paid_slot_unavailable','paid_ineligible','paid_mismatch')`,
              [row.payment_request_id, refund.id]
            )
          } else {
            const response = await fetchImpl(env.STRIPE_PAYMENT_ACTIONS_URL, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.STRIPE_PAYMENT_ACTIONS_TOKEN}`,
                'Content-Type': 'application/json',
                'Idempotency-Key': idempotencyKey,
              },
              body: JSON.stringify({
                action: row.action,
                ...payload,
                paymentRequestId: row.payment_request_id,
              }),
            })
            const result = await response.json().catch(() => ({}))
            if (row.action === 'create_calendar_event_and_confirm'
                && (result.conflict === true || response.status === 409)) {
              const client = await clientesPool.connect()
              try {
                await client.query('BEGIN')
                await client.query(
                  `UPDATE citas
                   SET status_cita='cancelada',estado_recordatorio='apagado',ultima_actualizacion=now()
                   WHERE id=$1 AND status_cita='pendiente'`,
                  [payload.appointmentId]
                )
                await client.query(
                  `UPDATE stripe_payment_requests
                   SET status='paid_slot_unavailable',updated_at=now()
                   WHERE id=$1 AND status='paid_pending_calendar'`,
                  [row.payment_request_id]
                )
                await queuePaymentAction(client, row.payment_request_id, 'refund_payment', {
                  paymentRequestId: row.payment_request_id,
                  paymentIntentId: payload.paymentIntentId,
                  reason: 'calendar_slot_unavailable',
                  amountMxn: Number(payload.amountMxn),
                })
                await client.query(
                  `UPDATE stripe_payment_outbox
                   SET status='done',processed_at=now(),claimed_at=NULL,last_error=NULL
                   WHERE id=$1`,
                  [row.id]
                )
                await client.query('COMMIT')
              } catch (error) {
                await client.query('ROLLBACK').catch(() => {})
                throw error
              } finally {
                client.release()
              }
              processed += 1
              continue
            }
            if (!response.ok || result.ok !== true) {
              throw new Error(`Acción posterior de pago respondió ${response.status}.`)
            }
            if (row.action === 'create_calendar_event_and_confirm') {
              const googleEventId = String(result.googleEventId || '').trim()
              if (!googleEventId) throw new Error('La confirmación de cita no devolvió googleEventId.')
              const appointmentUpdate = await clientesPool.query(
                `UPDATE citas SET google_event_id=$2,ultima_actualizacion=now()
                 WHERE id=$1 AND status_cita='pendiente'
                 RETURNING id`,
                [payload.appointmentId, googleEventId]
              )
              if (!appointmentUpdate.rows.length) {
                throw new Error('La cita ya no está pendiente; no se marcó como confirmada.')
              }
              await clientesPool.query(
                `UPDATE stripe_payment_requests SET status='booked',updated_at=now()
                 WHERE id=$1 AND status='paid_pending_calendar'`,
                [row.payment_request_id]
              )
            }
          }
          await clientesPool.query(
            `UPDATE stripe_payment_outbox
             SET status='done',processed_at=now(),claimed_at=NULL,last_error=NULL
             WHERE id=$1`,
            [row.id]
          )
          processed += 1
        } catch (error) {
          await clientesPool.query(
            `UPDATE stripe_payment_outbox
             SET status='failed',claimed_at=NULL,last_error=$2,
                 next_attempt_at=now()+make_interval(
                   secs => LEAST(3600,10*power(2,LEAST(attempt_count,8))::int)
                 )
             WHERE id=$1`,
            [row.id, String(error.message || 'Error procesando acción').slice(0, 240)]
          ).catch(() => {})
        }
      }
      return { processed, disabled: false }
    } finally {
      outboxRunning = false
    }
  }

  return { enabled, createPaymentLink, handleWebhook, processPaymentOutbox }
}
