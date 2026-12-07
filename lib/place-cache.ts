import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { PlaceAddress } from "@/lib/place-info";
import { transaction } from "@/lib/postgres";

const leaseSeconds = 10;
const publicCooldownMs = 1100;
type CacheKey = { index: number; provider: string };

async function claimRefresh(client: Pool | PoolClient, { index, provider }: CacheKey, token: string) {
  const claimed = await client.query(
    `INSERT INTO pixel_place_cache (pixel_index, provider, refresh_until, refresh_token)
     VALUES ($1, $2, clock_timestamp() + make_interval(secs => $4), $3)
     ON CONFLICT (pixel_index) DO UPDATE SET
       provider = EXCLUDED.provider,
       address = NULL,
       fetched_at = NULL,
       last_attempt_at = clock_timestamp(), refresh_until = EXCLUDED.refresh_until, refresh_token = EXCLUDED.refresh_token
     WHERE pixel_place_cache.refresh_until <= clock_timestamp()
       AND (pixel_place_cache.provider <> EXCLUDED.provider OR pixel_place_cache.address IS NULL)`,
    [index, provider, token, leaseSeconds]);
  return claimed.rowCount === 1;
}

function claimPublicRefresh(pool: Pool, key: CacheKey, token: string) {
  return transaction(pool, async (client) => {
    const { rows: [{ locked }] } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_xact_lock(148900, 2) AS locked");
    if (!locked) return false;
    const recent = await client.query(
      `SELECT 1 FROM pixel_place_cache WHERE provider = $1
         AND last_attempt_at > statement_timestamp() - make_interval(secs => $2)
         AND ((refresh_token IS NOT NULL AND refresh_until > statement_timestamp())
              OR last_attempt_at > statement_timestamp() - make_interval(secs => $3))
       LIMIT 1`, [key.provider, leaseSeconds, publicCooldownMs / 1000]);
    return !recent.rowCount && await claimRefresh(client, key, token);
  });
}

export async function cachedPlaceAddress(pool: Pool, key: CacheKey, publicService: boolean, lookup: () => Promise<PlaceAddress | undefined>) {
  const { rows: [entry] } = await pool.query<{ address: PlaceAddress | null }>(
    "SELECT address FROM pixel_place_cache WHERE pixel_index = $1 AND provider = $2", [key.index, key.provider]);
  if (entry?.address) return entry.address;

  const token = randomUUID();
  const claimed = publicService ? await claimPublicRefresh(pool, key, token) : await claimRefresh(pool, key, token);
  if (!claimed) return;

  const address = await lookup().catch(() => undefined);
  if (address) {
    await pool.query(
      `UPDATE pixel_place_cache SET address = $4, fetched_at = clock_timestamp(), last_attempt_at = clock_timestamp(),
         refresh_until = clock_timestamp(), refresh_token = NULL
       WHERE pixel_index = $1 AND provider = $2 AND refresh_token = $3`, [key.index, key.provider, token, address]);
  } else {
    await pool.query(
      `UPDATE pixel_place_cache SET last_attempt_at = clock_timestamp(),
         refresh_until = clock_timestamp() + interval '30 seconds', refresh_token = NULL
       WHERE pixel_index = $1 AND provider = $2 AND refresh_token = $3`, [key.index, key.provider, token]);
  }
  return address;
}
