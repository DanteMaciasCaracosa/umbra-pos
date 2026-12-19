# Stripe payment preparation

Stripe is intentionally unavailable unless every readiness setting below is
configured. No credentials belong in this repository.

## Required before enabling

1. Apply `stripe-payment-preparation.sql` to the `clientes` database.
2. Configure a live Stripe secret key and webhook signing secret.
3. Register `POST /webhooks/stripe` and subscribe to:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
4. Provide an internal, authenticated action endpoint for Calendar creation and
   WhatsApp confirmation. It must honor the `Idempotency-Key` header:
   - `create_calendar_event_and_confirm`: create the Calendar event, send the
     booking confirmation once, and return `{ "ok": true, "googleEventId": "…" }`.
     If Calendar shows the time is occupied, return HTTP 409 with
     `{ "ok": false, "conflict": true }`; the service cancels its provisional DB
     row and queues a full refund instead of confirming the appointment.
   - `send_unlock_confirmation`: send the unlock confirmation once and return
     `{ "ok": true }`.
5. Configure the API token used by the trusted caller of
   `POST /internal/stripe/payment-links`.
6. Set `STRIPE_PAYMENT_SCHEMA_READY=true` only after the migration and action
   endpoint are ready. Set `STRIPE_PAYMENTS_ENABLED=true` last.

The service remains disabled unless it also sees an `sk_live_` key, a `whsec_`
secret, both internal tokens, and the action endpoint URL. No Stripe test or
simulation key can enable it.

## Environment settings

- `STRIPE_PAYMENTS_ENABLED`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PAYMENT_API_TOKEN`
- `STRIPE_PAYMENT_ACTIONS_URL`
- `STRIPE_PAYMENT_ACTIONS_TOKEN`
- `STRIPE_PAYMENT_SCHEMA_READY`

The payment-link endpoint requires `x-umbra-payment-token`,
`Idempotency-Key`, a supported purpose, and a customer phone. The caller cannot
choose the amount: short-notice haircuts use the appointment-date price, and an
automatic no-show unlock is fixed at MXN $200.

Payment-link creation does not reserve an appointment. A verified, paid webhook
rechecks the slot while holding the same slot advisory lock used by booking
operations. Only then can it insert the appointment and queue the Calendar and
confirmation action. If the slot is no longer available, a full refund is
queued with Stripe idempotency protection.

The unlock purpose is accepted only for a currently banned customer with exactly
two absences and a latest ban-history entry from `auto:inasistencia`. After a
verified payment, the transaction sets `inasistencias` to 1, changes the state
to active, writes the ban history and admin audit, then queues the confirmation.
Administrative bans are not eligible.

## Safe simulations

Run:

```sh
node --test server/stripe-payment-preparation.test.js server/payroll.test.js
```

The tests use fake database and HTTP clients. They do not create Stripe links,
send messages, reserve production slots, or modify customer records.
