import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  STRIPE_PAYMENT_PURPOSE,
  buildStripePaymentLinkForm,
  classifyStripeCheckoutEvent,
  createStripePaymentService,
  haircutPriceForAppointment,
  isAutomaticNoShowUnlockEligible,
  planVerifiedPaymentSettlement,
  planStripePaymentTransition,
  parseMexicoAppointmentStart,
  stripePaymentsEnabled,
  stripeIdempotencyKey,
  stripeActionIdempotencyKey,
  StripePaymentsDisabledError,
  validateShortNoticeAppointment,
  verifyStripeWebhookSignature,
} from './stripe-payment-preparation.js'

const fullyConfiguredSimulation = {
  STRIPE_PAYMENTS_ENABLED: 'true',
  STRIPE_SECRET_KEY: 'sk_live_simulation_only',
  STRIPE_WEBHOOK_SECRET: 'whsec_simulation_only',
  STRIPE_PAYMENT_API_TOKEN: 'internal-api-simulation-token-longer-than-24',
  STRIPE_PAYMENT_ACTIONS_URL: 'https://internal.example.test/payment-actions',
  STRIPE_PAYMENT_ACTIONS_TOKEN: 'internal-action-simulation-token-longer-than-24',
  STRIPE_PAYMENT_SCHEMA_READY: 'true',
}

test('Stripe queda apagado salvo llave live, secreto de firma y activación explícita', () => {
  assert.equal(stripePaymentsEnabled({}), false)
  assert.equal(stripePaymentsEnabled({
    STRIPE_PAYMENTS_ENABLED: 'true',
    STRIPE_SECRET_KEY: 'sk_test_simulation',
    STRIPE_WEBHOOK_SECRET: 'whsec_simulation',
  }), false)
  assert.equal(stripePaymentsEnabled({
    ...fullyConfiguredSimulation,
  }), true)
})

test('precio del corte sigue la fecha local de la cita en Morelia', () => {
  assert.equal(haircutPriceForAppointment('2026-11-30T10:00:00-06:00'), 150)
  assert.equal(haircutPriceForAppointment('2026-12-01T10:00:00-06:00'), 180)
  assert.equal(haircutPriceForAppointment('2026-12-01T05:30:00Z'), 150,
    '00:30 del 1 de diciembre UTC todavía es 30 de noviembre en Morelia')
  assert.equal(haircutPriceForAppointment('2026-12-01 00:30:00'), 180,
    'una cadena local sin zona se interpreta como Morelia')
})

test('las fechas locales sin zona se interpretan como Morelia, no como la zona del servidor', () => {
  assert.equal(
    parseMexicoAppointmentStart('2026-12-01 09:20:00').toISOString(),
    '2026-12-01T15:20:00.000Z',
  )
})

test('short notice permite solo una cita futura menor a 30 minutos en slot válido', () => {
  const now = new Date('2026-11-30T15:00:00-06:00')
  assert.equal(validateShortNoticeAppointment('2026-11-30T15:20:00-06:00', now).ok, true)
  assert.equal(validateShortNoticeAppointment('2026-11-30T15:10:00-06:00', now).reason, 'invalid_slot_increment')
  assert.equal(validateShortNoticeAppointment('2026-11-30T15:30:00-06:00', now).reason, 'ordinary_booking_required',
    'exactly 30 minutes remains on the ordinary booking path')
  assert.equal(validateShortNoticeAppointment('2026-11-30T15:40:00-06:00', now).reason, 'ordinary_booking_required')
  assert.equal(validateShortNoticeAppointment('2026-11-30T14:40:00-06:00', now).reason, 'appointment_not_future')
})

test('Payment Link simulado incorpora propósito, cliente, fecha y monto inmutable en metadata', () => {
  const form = buildStripePaymentLinkForm({
    id: 'payment-a',
    purpose: STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING,
    customerPhone: '+52 443 123 4567',
    customerName: 'Cliente QA',
    appointmentStart: '2026-12-01T10:00:00-06:00',
    amountMxn: 180,
  })
  assert.equal(form.get('line_items[0][price_data][currency]'), 'mxn')
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '18000')
  assert.equal(form.get('metadata[purpose]'), 'short_notice_booking')
  assert.equal(form.get('payment_intent_data[metadata][customer_phone]'), '524431234567')
  assert.equal(form.get('metadata[appointment_date_mx]'), '2026-12-01')
  assert.equal(form.get('restrictions[completed_sessions][limit]'), '1')
  assert.throws(() => buildStripePaymentLinkForm({
    id: 'bad-unlock',
    purpose: STRIPE_PAYMENT_PURPOSE.NO_SHOW_UNLOCK,
    customerPhone: '4431234567',
    amountMxn: 150,
  }), /precio fijo de \$200 MXN/)
  assert.throws(() => buildStripePaymentLinkForm({
    id: 'wrong-date-price',
    purpose: STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING,
    customerPhone: '4431234567',
    appointmentStart: '2026-12-01T10:00:00-06:00',
    amountMxn: 150,
  }), /corresponder al precio vigente en la fecha de cita/)
})

test('el desbloqueo solo admite el último ban automático con exactamente dos inasistencias', () => {
  assert.equal(isAutomaticNoShowUnlockEligible({
    estado: 'baneado', inasistencias: 2, lastAction: 'ban', lastAdminUser: 'auto:inasistencia',
  }), true)
  assert.equal(isAutomaticNoShowUnlockEligible({
    estado: 'baneado', inasistencias: 2, lastAction: 'ban', lastAdminUser: 'admin',
  }), false)
  assert.equal(isAutomaticNoShowUnlockEligible({
    estado: 'baneado', inasistencias: 3, lastAction: 'ban', lastAdminUser: 'auto:inasistencia',
  }), false)
  assert.equal(isAutomaticNoShowUnlockEligible({
    estado: 'activo', inasistencias: 2, lastAction: 'ban', lastAdminUser: 'auto:inasistencia',
  }), false)
})

test('webhook firmado valida HMAC y rechaza cuerpo alterado o timestamp viejo', () => {
  const secret = 'whsec_simulation_only'
  const rawBody = Buffer.from('{"id":"evt_simulated","type":"checkout.session.completed"}')
  const timestamp = 1_800_000_000
  const digest = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex')
  const header = `t=${timestamp},v1=${digest}`
  assert.equal(verifyStripeWebhookSignature(rawBody, header, secret, { nowSeconds: timestamp }), true)
  assert.equal(verifyStripeWebhookSignature(Buffer.from('tampered'), header, secret, { nowSeconds: timestamp }), false)
  assert.equal(verifyStripeWebhookSignature(rawBody, header, secret, { nowSeconds: timestamp + 301 }), false)
})

test('eventos de checkout fallidos, pendientes y pagados quedan diferenciados', () => {
  const session = { id: 'cs_simulated', payment_status: 'unpaid' }
  assert.equal(classifyStripeCheckoutEvent({
    id: 'evt_pending', type: 'checkout.session.completed', data: { object: session },
  }).action, 'pending')
  assert.equal(classifyStripeCheckoutEvent({
    id: 'evt_paid', type: 'checkout.session.async_payment_succeeded',
    data: { object: { ...session, payment_status: 'paid' } },
  }).action, 'settle')
  assert.equal(classifyStripeCheckoutEvent({
    id: 'evt_failed', type: 'checkout.session.async_payment_failed', data: { object: session },
  }).action, 'failed')
  assert.deepEqual(planStripePaymentTransition('pending', 'settle'), {
    action: 'settle', status: 'pending',
  })
  assert.deepEqual(planStripePaymentTransition('unlocked', 'settle'), {
    action: 'duplicate', status: 'unlocked',
  })
})

test('solo el webhook verificado y pagado puede reservar o desbloquear; replay no repite acciones', () => {
  const payment = { purpose: STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING, amount_mxn: 180 }
  const paid = { payment_status: 'paid', amount_total: 18000, currency: 'mxn' }
  assert.deepEqual(planVerifiedPaymentSettlement({
    payment, session: { ...paid, payment_status: 'unpaid' }, slotAvailable: true,
  }), { status: 'pending', action: null })
  assert.deepEqual(planVerifiedPaymentSettlement({
    payment, session: paid, slotAvailable: true,
  }), { status: 'paid_pending_calendar', action: 'create_calendar_event_and_confirm' })
  assert.deepEqual(planVerifiedPaymentSettlement({
    payment, session: paid, slotAvailable: false,
  }), { status: 'paid_slot_unavailable', action: 'refund_payment' })
  assert.deepEqual(planVerifiedPaymentSettlement({
    payment,
    session: { ...paid, metadata: { payment_request_id: 'another-payment' } },
    slotAvailable: true,
  }), { status: 'paid_mismatch', action: 'refund_payment' })
  assert.deepEqual(planVerifiedPaymentSettlement({
    payment: { purpose: STRIPE_PAYMENT_PURPOSE.NO_SHOW_UNLOCK, amount_mxn: 200 },
    session: { payment_status: 'paid', amount_total: 20000, currency: 'mxn' },
    unlockEligible: false,
  }), { status: 'paid_ineligible', action: 'refund_payment' })
  assert.deepEqual(planVerifiedPaymentSettlement({
    payment: { purpose: STRIPE_PAYMENT_PURPOSE.NO_SHOW_UNLOCK, amount_mxn: 200 },
    session: { payment_status: 'paid', amount_total: 20000, currency: 'mxn' },
    unlockEligible: true,
  }), { status: 'unlocked', action: 'send_unlock_confirmation' })
  assert.match(stripeIdempotencyKey('payment-a'), /^umbra_[a-f0-9]{64}$/)
  assert.equal(
    stripeActionIdempotencyKey('payment-a', 'refund_payment'),
    stripeActionIdempotencyKey('payment-a', 'refund_payment'),
  )
})

test('con Stripe desactivado, no consulta DB ni realiza solicitudes', async () => {
  let touchedDatabase = false
  let touchedNetwork = false
  const service = createStripePaymentService({
    clientesPool: { connect: async () => { touchedDatabase = true } },
    env: {},
    fetchImpl: async () => { touchedNetwork = true },
  })
  assert.equal(service.enabled(), false)
  await assert.rejects(
    service.createPaymentLink({
      purpose: STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING,
      customerPhone: '4431234567',
      appointmentStart: '2026-12-01T09:20:00-06:00',
    }, 'simulated-idempotency-key'),
    StripePaymentsDisabledError,
  )
  assert.equal(touchedDatabase, false)
  assert.equal(touchedNetwork, false)
})

test('crear enlace simulado calcula $180 por fecha y usa metadata/idempotencia sin llamar Stripe real', async () => {
  let formSent
  let requestHeaders
  const payment = {
    id: 'payment-simulated',
    purpose: STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING,
    customer_phone: '+5214431234567',
    customer_name: 'Cliente QA',
    appointment_start: '2026-12-01T15:20:00.000Z',
    amount_mxn: 180,
    currency: 'mxn',
    status: 'pending',
    idempotency_key: 'stable-database-idempotency-hash',
  }
  const dbQueries = []
  const client = {
    async query(sql, params = []) {
      dbQueries.push(sql)
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] }
      if (sql.includes('FROM stripe_payment_requests')) return { rows: [] }
      if (sql.includes('FROM usuarios_chatbot')) {
        return { rows: [{ telefono: payment.customer_phone, nombre: payment.customer_name, estado: 'activo', inasistencias: 0 }] }
      }
      if (sql.includes('SELECT EXISTS')) return { rows: [{ occupied: false }] }
      if (sql.includes('INSERT INTO stripe_payment_requests')) return { rows: [payment] }
      return { rows: [] }
    },
    release() {},
  }
  const clientesPool = {
    async connect() { return client },
    async query(sql) {
      dbQueries.push(sql)
      return { rows: [] }
    },
  }
  const service = createStripePaymentService({
    clientesPool,
    env: fullyConfiguredSimulation,
    clock: () => new Date('2026-12-01T09:00:00-06:00'),
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://api.stripe.com/v1/payment_links')
      requestHeaders = options.headers
      formSent = new URLSearchParams(options.body)
      return {
        ok: true,
        status: 200,
        async json() { return { id: 'plink_simulated', url: 'https://buy.stripe.com/simulation-only' } },
      }
    },
  })
  const result = await service.createPaymentLink({
    purpose: STRIPE_PAYMENT_PURPOSE.SHORT_NOTICE_BOOKING,
    customerPhone: '4431234567',
    customerName: 'Cliente QA',
    appointmentStart: '2026-12-01T09:20:00-06:00',
  }, 'simulation-idempotency-key-001')
  assert.equal(result.amountMxn, 180)
  assert.equal(result.paymentUrl, 'https://buy.stripe.com/simulation-only')
  assert.equal(formSent.get('line_items[0][price_data][unit_amount]'), '18000')
  assert.equal(formSent.get('metadata[purpose]'), 'short_notice_booking')
  assert.equal(formSent.get('metadata[customer_phone]'), '5214431234567')
  assert.match(requestHeaders['Idempotency-Key'], /^umbra_[a-f0-9]{64}$/)
  assert.equal(requestHeaders['Stripe-Version'], '2025-07-30.basil')
  assert.ok(dbQueries.some((sql) => sql.includes('INSERT INTO stripe_payment_requests')))
})

test('la cola simula y deduplica la acción de confirmación después del pago', async () => {
  const sqlCalls = []
  let actionRequest
  const clientesPool = {
    async query(sql, params = []) {
      sqlCalls.push({ sql, params })
      if (sql.includes('WITH next_actions')) {
        return {
          rows: [{
            id: 7,
            payment_request_id: 'payment-unlock-simulated',
            action: 'send_unlock_confirmation',
            payload: { customerPhone: '+5214431234567', inasistencias: 1 },
          }],
        }
      }
      return { rows: [] }
    },
  }
  const service = createStripePaymentService({
    clientesPool,
    env: fullyConfiguredSimulation,
    fetchImpl: async (url, options) => {
      actionRequest = { url, options }
      return { ok: true, status: 200, async json() { return { ok: true } } }
    },
  })
  assert.deepEqual(await service.processPaymentOutbox(), { processed: 1, disabled: false })
  assert.equal(actionRequest.url, fullyConfiguredSimulation.STRIPE_PAYMENT_ACTIONS_URL)
  assert.equal(actionRequest.options.headers.Authorization,
    `Bearer ${fullyConfiguredSimulation.STRIPE_PAYMENT_ACTIONS_TOKEN}`)
  assert.match(actionRequest.options.headers['Idempotency-Key'], /^umbra_action_[a-f0-9]{64}$/)
  assert.ok(sqlCalls.some(({ sql }) => sql.includes("SET status='done'")))
})

test('el conflicto de horario pagado prepara reembolso, probado con una respuesta Stripe falsa', async () => {
  const sqlCalls = []
  let refundRequest
  const clientesPool = {
    async query(sql, params = []) {
      sqlCalls.push({ sql, params })
      if (sql.includes('WITH next_actions')) {
        return {
          rows: [{
            id: 8,
            payment_request_id: 'payment-conflict-simulated',
            action: 'refund_payment',
            payload: { paymentIntentId: 'pi_simulated', reason: 'paid_slot_unavailable' },
          }],
        }
      }
      return { rows: [] }
    },
  }
  const service = createStripePaymentService({
    clientesPool,
    env: fullyConfiguredSimulation,
    fetchImpl: async (url, options) => {
      refundRequest = { url, options }
      return { ok: true, status: 200, async json() { return { id: 're_simulated' } } }
    },
  })
  assert.deepEqual(await service.processPaymentOutbox(), { processed: 1, disabled: false })
  assert.equal(refundRequest.url, 'https://api.stripe.com/v1/refunds')
  assert.equal(new URLSearchParams(refundRequest.options.body).get('payment_intent'), 'pi_simulated')
  assert.match(refundRequest.options.headers['Idempotency-Key'], /^umbra_action_[a-f0-9]{64}$/)
  assert.ok(sqlCalls.some(({ sql, params }) => (
    sql.includes("SET status='refunded'") && params[1] === 're_simulated'
  )))
})

test('conflicto detectado en Calendar cancela la cita provisional y encola reembolso', async () => {
  const poolCalls = []
  const txCalls = []
  const client = {
    async query(sql, params = []) {
      txCalls.push({ sql, params })
      return { rows: [] }
    },
    release() {},
  }
  const clientesPool = {
    async query(sql, params = []) {
      poolCalls.push({ sql, params })
      if (sql.includes('WITH next_actions')) {
        return {
          rows: [{
            id: 9,
            payment_request_id: 'payment-calendar-conflict',
            action: 'create_calendar_event_and_confirm',
            payload: {
              appointmentId: 77,
              paymentIntentId: 'pi_calendar_conflict',
              amountMxn: 180,
            },
          }],
        }
      }
      return { rows: [] }
    },
    async connect() { return client },
  }
  const service = createStripePaymentService({
    clientesPool,
    env: fullyConfiguredSimulation,
    fetchImpl: async () => ({
      ok: false,
      status: 409,
      async json() { return { ok: false, conflict: true } },
    }),
  })
  assert.deepEqual(await service.processPaymentOutbox(), { processed: 1, disabled: false })
  assert.ok(txCalls.some(({ sql, params }) => (
    sql.includes("SET status_cita='cancelada'") && params[0] === 77
  )))
  assert.ok(txCalls.some(({ sql, params }) => (
    sql.includes("SET status='paid_slot_unavailable'") && params[0] === 'payment-calendar-conflict'
  )))
  assert.ok(txCalls.some(({ sql, params }) => (
    sql.includes('INSERT INTO stripe_payment_outbox')
      && params[1] === 'refund_payment'
      && JSON.parse(params[2]).paymentIntentId === 'pi_calendar_conflict'
  )))
  assert.ok(txCalls.some(({ sql }) => sql === 'COMMIT'))
})
