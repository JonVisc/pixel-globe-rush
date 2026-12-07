ALTER TABLE pixel_drawings DROP CONSTRAINT pixel_drawings_state_check;
ALTER TABLE pixel_drawings ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE pixel_drawings ADD CONSTRAINT pixel_drawings_state_check
  CHECK (state IN ('held', 'released', 'confirmed', 'checkout', 'securing'));
ALTER TABLE pixel_drawings ADD CONSTRAINT pixel_drawings_legacy_expiry_check
  CHECK (state <> 'held' OR expires_at IS NOT NULL);
ALTER TABLE pixel_drawings ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE pixel_drawings ADD COLUMN checkout_revision integer CHECK (checkout_revision >= 0);

CREATE UNIQUE INDEX pixel_drawings_active_checkout ON pixel_drawings (owner_id)
  WHERE state IN ('checkout', 'securing');

CREATE TABLE payment_attempts (
  id uuid PRIMARY KEY,
  drawing_id uuid NOT NULL UNIQUE REFERENCES pixel_drawings(id),
  provider text NOT NULL CHECK (provider <> ''),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'capture_pending', 'succeeded', 'cancelled', 'declined')),
  failure_code text,
  review_state text CHECK (review_state IN ('refund_review', 'dispute_review')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX payment_attempts_pending_capture ON payment_attempts (updated_at) WHERE status = 'capture_pending';

CREATE TABLE payment_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  attempt_id uuid NOT NULL REFERENCES payment_attempts(id),
  kind text NOT NULL CHECK (kind IN ('refund_review', 'dispute_review')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX payment_events_by_attempt ON payment_events (attempt_id);

-- A separate durable ledger simulates the provider. No card data is stored.
CREATE TABLE simulated_payments (
  attempt_id uuid PRIMARY KEY REFERENCES payment_attempts(id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  state text NOT NULL CHECK (state IN ('authorized', 'captured', 'cancelled', 'declined')),
  captured_at timestamptz,
  CHECK ((state = 'captured') = (captured_at IS NOT NULL))
);

-- Claims with an infinite expiry are securing and unpublished. A null expiry
-- still means a paid claim, so the legacy reads and indexes remain valid.
COMMENT ON COLUMN pixel_claims.expires_at IS 'Finite: legacy hold. Infinity: securing during capture. Null: confirmed purchase.';
