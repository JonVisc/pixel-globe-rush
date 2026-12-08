CREATE TABLE stripe_checkouts (
  payment_attempt_id uuid PRIMARY KEY REFERENCES payment_attempts(id),
  livemode boolean NOT NULL,
  session_id text,
  payment_intent_id text,
  charge_id text,
  UNIQUE (livemode, session_id),
  UNIQUE (livemode, payment_intent_id),
  UNIQUE (livemode, charge_id)
);

CREATE TABLE stripe_webhook_events (
  livemode boolean NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  object_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'processed', 'failed')),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz,
  PRIMARY KEY (livemode, event_id),
  CHECK ((status = 'processing') = (lease_until IS NOT NULL))
);

CREATE INDEX stripe_webhook_events_actionable ON stripe_webhook_events
  (livemode, (COALESCE(lease_until, available_at)), received_at) WHERE status IN ('pending', 'processing');

CREATE TABLE stripe_payment_reviews (
  livemode boolean NOT NULL,
  review_type text NOT NULL CHECK (review_type IN ('refund', 'dispute')),
  stripe_object_id text NOT NULL,
  payment_attempt_id uuid NOT NULL REFERENCES stripe_checkouts(payment_attempt_id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  stripe_outcome text NOT NULL CHECK (stripe_outcome <> ''),
  evidence_due_at timestamptz,
  disposition text NOT NULL DEFAULT 'open' CHECK (disposition IN ('open', 'retain', 'release_approved', 'released')),
  reviewed_by text,
  reviewed_at timestamptz,
  released_at timestamptz,
  PRIMARY KEY (livemode, review_type, stripe_object_id),
  CHECK ((disposition <> 'open') = (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CHECK ((disposition = 'released') = (released_at IS NOT NULL))
);

CREATE INDEX stripe_payment_reviews_by_attempt ON stripe_payment_reviews (payment_attempt_id);
CREATE INDEX stripe_payment_reviews_open_deadlines ON stripe_payment_reviews (livemode, evidence_due_at)
  WHERE disposition = 'open' AND evidence_due_at IS NOT NULL;
