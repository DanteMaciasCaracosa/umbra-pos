-- Prepared only. Apply this migration before enabling STRIPE_PAYMENTS_ENABLED.
-- Pending payment requests do not reserve appointment slots.
CREATE TABLE IF NOT EXISTS stripe_payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose TEXT NOT NULL CHECK (purpose IN ('short_notice_booking','automatic_no_show_unlock')),
  customer_phone TEXT NOT NULL,
  customer_name TEXT,
  appointment_start TIMESTAMPTZ,
  amount_mxn INTEGER NOT NULL CHECK (amount_mxn > 0),
  currency TEXT NOT NULL DEFAULT 'mxn' CHECK (currency='mxn'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending','failed','paid_pending_calendar','paid_slot_unavailable','paid_ineligible',
    'paid_mismatch','booked','unlocked','refunded'
  )),
  idempotency_key TEXT NOT NULL UNIQUE,
  stripe_payment_link_id TEXT UNIQUE,
  stripe_payment_url TEXT,
  stripe_checkout_session_id TEXT UNIQUE,
  stripe_payment_intent_id TEXT,
  stripe_refund_id TEXT,
  appointment_id BIGINT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (purpose='short_notice_booking' AND appointment_start IS NOT NULL AND amount_mxn IN (150,180))
    OR (purpose='automatic_no_show_unlock' AND appointment_start IS NULL AND amount_mxn=200)
  )
);

CREATE INDEX IF NOT EXISTS stripe_payment_requests_customer_idx
  ON stripe_payment_requests (customer_phone, created_at DESC);
CREATE INDEX IF NOT EXISTS stripe_payment_requests_status_idx
  ON stripe_payment_requests (status, created_at);

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  stripe_event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payment_request_id UUID REFERENCES stripe_payment_requests(id),
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing','processed','ignored','failed')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS stripe_payment_outbox (
  id BIGSERIAL PRIMARY KEY,
  payment_request_id UUID NOT NULL REFERENCES stripe_payment_requests(id),
  action TEXT NOT NULL CHECK (action IN (
    'create_calendar_event_and_confirm','send_unlock_confirmation','refund_payment'
  )),
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  claimed_at TIMESTAMPTZ,
  UNIQUE (payment_request_id, action)
);

CREATE INDEX IF NOT EXISTS stripe_payment_outbox_pending_idx
  ON stripe_payment_outbox (next_attempt_at,created_at)
  WHERE status IN ('pending','failed');
