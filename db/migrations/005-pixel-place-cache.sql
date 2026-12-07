CREATE TABLE pixel_place_cache (
  pixel_index integer PRIMARY KEY CHECK (pixel_index BETWEEN 0 AND 3425363),
  provider text NOT NULL,
  address jsonb CHECK (jsonb_typeof(address) = 'object'),
  fetched_at timestamptz,
  last_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  refresh_until timestamptz NOT NULL,
  refresh_token uuid,
  CHECK ((address IS NULL) = (fetched_at IS NULL))
);

CREATE INDEX pixel_place_cache_recent_attempts ON pixel_place_cache (provider, last_attempt_at DESC);
