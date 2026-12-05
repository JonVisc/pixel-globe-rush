CREATE TABLE pixel_drafts (
  owner_id uuid PRIMARY KEY,
  pixels jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(pixels) = 'array'),
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE pixel_drawings (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES pixel_drafts(owner_id),
  pixels jsonb NOT NULL CHECK (jsonb_typeof(pixels) = 'array' AND jsonb_array_length(pixels) > 0),
  state text NOT NULL DEFAULT 'held' CHECK (state IN ('held', 'released', 'confirmed')),
  expires_at timestamptz NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  confirmed_at timestamptz,
  payment_reference text UNIQUE,
  CHECK ((state = 'confirmed') = (confirmed_at IS NOT NULL AND payment_reference IS NOT NULL))
);

CREATE INDEX pixel_drawings_by_owner ON pixel_drawings (owner_id, created_at DESC, id DESC);

-- A non-null expiry is a hold. A null expiry is a permanent, paid claim.
CREATE TABLE pixel_claims (
  pixel_index integer PRIMARY KEY CHECK (pixel_index BETWEEN 0 AND 3425363),
  drawing_id uuid NOT NULL REFERENCES pixel_drawings(id),
  color text NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  expires_at timestamptz
);

CREATE INDEX pixel_claims_by_drawing ON pixel_claims (drawing_id);
CREATE INDEX pixel_claims_confirmed ON pixel_claims (pixel_index) WHERE expires_at IS NULL;
