import { createHash } from "node:crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import type { Pool } from "pg";
import type { PixelEntry } from "@/lib/drawing";
import type { PixelBandVersion, PixelManifest } from "@/lib/pixel-feed";
import { PIXEL_FEED_RECORD_BYTES, PIXELS_PER_BAND } from "@/lib/pixel-feed";
import { PIXEL_OVERVIEW_COLUMNS, PIXEL_OVERVIEW_ROWS, PIXEL_OVERVIEW_SCALE } from "@/lib/pixel-feed";
import { COLUMNS } from "@/lib/pixel-grid";
import { databasePool } from "@/lib/postgres";
import { loadServerPaintInventory } from "@/lib/server-paint-eligibility";

const cacheTime = 300;
const manifestTag = "pixel-feed-manifest";
export class PixelFeedChanged extends Error {}

export function encodePixelBand(pixels: PixelEntry[]) {
  const bytes = Buffer.alloc(pixels.length * PIXEL_FEED_RECORD_BYTES);
  const digest = createHash("sha256");
  for (const [position, [index, color]] of pixels.entries()) {
    const offset = position * PIXEL_FEED_RECORD_BYTES;
    bytes.writeUInt32LE(index, offset);
    bytes.writeUIntBE(Number.parseInt(color.slice(1), 16), offset + 4, 3);
    digest.update(`${index}${color}`);
  }
  return {
    version: digest.digest("hex"),
    encoded: bytes.toString("base64")
  };
}

function databaseCacheKey() {
  return createHash("sha256").update(process.env.DATABASE_URL?.trim() ?? "").digest("hex");
}

export function getPixelBand(band: number, version: string) {
  return unstable_cache(async () => {
    const pool = databasePool();
    if (!pool) return encodePixelBand([]);
    const start = band * PIXELS_PER_BAND;
    const { rows } = await pool.query<{ pixel_index: number; color: string }>(
      `SELECT pixel_index, color FROM pixel_claims WHERE expires_at IS NULL
       AND pixel_index >= $1 AND pixel_index < $2 ORDER BY pixel_index`, [start, start + PIXELS_PER_BAND]);
    const entry = encodePixelBand(rows.map(({ pixel_index, color }) => [pixel_index, color]));
    if (entry.version !== version) throw new PixelFeedChanged();
    return entry;
  }, ["pixel-feed-band-v1", databaseCacheKey(), String(band), version], { revalidate: cacheTime })();
}

export async function readPixelManifest(pool: Pool): Promise<PixelManifest> {
  const { bits, total } = await loadServerPaintInventory();
  const { rows } = await pool.query<PixelBandVersion & { purchased: number; eligible_purchased: number }>(
    `SELECT pixel_index / $1::integer AS band,
       encode(sha256(convert_to(string_agg(pixel_index::text || color, '' ORDER BY pixel_index), 'UTF8')), 'hex') AS version,
       count(*)::integer AS purchased,
       count(*) FILTER (WHERE get_bit($2::bytea, pixel_index) = 1)::integer AS eligible_purchased
     FROM pixel_claims WHERE expires_at IS NULL GROUP BY band ORDER BY band`, [PIXELS_PER_BAND, bits]);
  const bands = rows.map(({ band, version }) => ({ band, version }));
  const inventory = { purchased: 0, remaining: total };
  for (const row of rows) {
    inventory.purchased += row.purchased;
    inventory.remaining -= row.eligible_purchased;
  }
  if (!bands.length) return { bands, inventory };

  const { rows: samples } = await pool.query<{ block: number; color: string }>(
    `SELECT DISTINCT ON (block) (pixel_index / $1::integer / $2::integer) * $3::integer
       + (pixel_index % $1::integer) / $2::integer AS block, color
     FROM pixel_claims WHERE expires_at IS NULL ORDER BY block, pixel_index`,
    [COLUMNS, PIXEL_OVERVIEW_SCALE, PIXEL_OVERVIEW_COLUMNS]);
  const overview = Buffer.alloc(PIXEL_OVERVIEW_COLUMNS * PIXEL_OVERVIEW_ROWS * 4);
  for (const { block, color } of samples) {
    overview.writeUIntBE(Number.parseInt(color.slice(1), 16), block * 4, 3);
    overview[block * 4 + 3] = 255;
  }
  return { bands, inventory, overview: overview.toString("base64") };
}

export function getPixelManifest() {
  return unstable_cache(async (): Promise<PixelManifest> => {
    const pool = databasePool();
    return pool ? readPixelManifest(pool) : { bands: [] };
  }, ["pixel-feed-manifest-v3", databaseCacheKey()], { tags: [manifestTag], revalidate: cacheTime })();
}

export function invalidatePurchasedPixels() {
  try {
    revalidateTag(manifestTag);
  } catch {
    // The purchase has already committed. Cache expiry covers a failed invalidation.
    console.error("Could not invalidate the purchased pixel feed.");
  }
}
