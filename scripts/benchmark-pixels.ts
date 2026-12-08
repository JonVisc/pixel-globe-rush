import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { Pool } from "pg";
import type { PoolClient } from "pg";
import { benchmarkArtwork } from "./pixel-benchmark-art";
import type { BenchmarkArtwork } from "./pixel-benchmark-art";
import { CONFIRMED_PAGE_SIZE } from "@/lib/drawing";
import { getSharedPurchase, listConfirmedPixels } from "@/lib/drawing-store";
import { getOwnedPixelSelection } from "@/lib/pixel-content-store";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";
import { PIXEL_PRICE_CENTS } from "@/lib/pixel-paint";
import { loadServerPaintEligibility } from "@/lib/server-paint-eligibility";

const tiers = [100_000, 250_000, 500_000, 750_000];
const tables = "payment_events, simulated_payments, payment_attempts, pixel_claims, pixel_content, pixel_drawings, pixel_drafts, owners, pixel_place_cache";
const seed = 20261208;

function benchmarkConnection() {
  const url = URL.parse(process.env.BENCHMARK_DATABASE_URL ?? "");
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/pixel_globe_rush_benchmark" || url.search || url.hash) {
    throw new Error("Set BENCHMARK_DATABASE_URL to a local pixel_globe_rush_benchmark database without URL parameters.");
  }
  return url.href;
}

async function initialize(client: PoolClient, connection: string, command: string) {
  const { rows: [marker] } = await client.query("SELECT to_regclass('public.pixel_benchmark_marker') IS NOT NULL AS present");
  if (!marker.present) {
    if (command !== "run") throw new Error("Run the benchmark first to initialize this database.");
    const { rowCount } = await client.query("SELECT 1 FROM pg_class JOIN pg_namespace ON pg_namespace.oid = relnamespace WHERE nspname = 'public' LIMIT 1");
    if (rowCount) throw new Error("The benchmark needs an empty database on first use.");
    await client.query(`CREATE TABLE public.pixel_benchmark_marker (fixture text PRIMARY KEY CHECK (fixture = 'pixel-art-v1'));
      INSERT INTO public.pixel_benchmark_marker VALUES ('pixel-art-v1')`);
  }
  const markerRows = await client.query("SELECT fixture FROM public.pixel_benchmark_marker WHERE fixture = 'pixel-art-v1'");
  if (markerRows.rowCount !== 1) throw new Error("The benchmark database marker is invalid.");
  if (command === "run") {
    execFileSync(process.execPath, ["scripts/migrate-db.mjs"], {
      env: { ...process.env, DATABASE_URL: connection, VERCEL: "" }, stdio: "inherit"
    });
  }
}

async function loadBatch(client: PoolClient, batch: BenchmarkArtwork[]) {
  const rows = batch.map((art) => ({ ...art, id: randomUUID() }));
  await client.query(
    `INSERT INTO benchmark_art_batch
     SELECT * FROM jsonb_to_recordset($1::jsonb)
     AS artwork(id uuid, owner_id uuid, content_id uuid, statement text, website_url text, pixels jsonb)`, [JSON.stringify(rows)]);
  await client.query(`
    INSERT INTO owners (id) SELECT DISTINCT owner_id FROM benchmark_art_batch ON CONFLICT (id) DO NOTHING;
    INSERT INTO pixel_content (id, owner_id, statement, website_url)
    SELECT DISTINCT content_id, owner_id, statement, website_url FROM benchmark_art_batch ON CONFLICT (id) DO NOTHING;
    INSERT INTO pixel_drawings (id, owner_id, pixels, state, amount_cents, confirmed_at, payment_reference)
    SELECT id, owner_id, pixels, 'confirmed', jsonb_array_length(pixels) * ${PIXEL_PRICE_CENTS}, now(), 'benchmark-' || id::text
    FROM benchmark_art_batch;
    INSERT INTO pixel_claims (pixel_index, color, drawing_id, content_id)
    SELECT (pixel->>0)::integer, pixel->>1, id, content_id
    FROM benchmark_art_batch CROSS JOIN LATERAL jsonb_array_elements(pixels) AS entries(pixel)
    ORDER BY (pixel->>0)::integer;
    TRUNCATE benchmark_art_batch`);
}

function loader(client: PoolClient, artwork: Generator<BenchmarkArtwork>) {
  let pending = artwork.next();
  let offset = 0;
  return async (count: number) => {
    const started = performance.now();
    await client.query("BEGIN");
    try {
      await client.query(`CREATE TEMP TABLE benchmark_art_batch (
        id uuid, owner_id uuid, content_id uuid, statement text, website_url text, pixels jsonb
      ) ON COMMIT DROP`);
      while (count > 0) {
        const batch: BenchmarkArtwork[] = [];
        for (let i = 0; i < 24 && count > 0 && !pending.done; i++) {
          const art = pending.value;
          const take = Math.min(count, art.pixels.length - offset);
          batch.push({ ...art, pixels: art.pixels.slice(offset, offset + take) });
          count -= take;
          offset += take;
          if (offset === art.pixels.length) {
            pending = artwork.next();
            offset = 0;
          }
        }
        if (!batch.length) throw new Error("The requested tier exceeds the artwork inventory.");
        await loadBatch(client, batch);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    return Math.round(performance.now() - started);
  };
}

function timings(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  return [0.5, 0.95].map((p) => sorted[Math.ceil(sorted.length * p) - 1].toFixed(2)).join(" / ");
}

async function measure(pool: Pool, seedMs: number | null) {
  const { rows: [counts] } = await pool.query<{ pixels: number; drawings: number; companies: number; indexes: string; storage: string }>(
    `SELECT (SELECT count(*)::int FROM pixel_claims WHERE expires_at IS NULL) AS pixels,
       (SELECT count(*)::int FROM pixel_drawings) AS drawings, (SELECT count(*)::int FROM owners) AS companies,
       pg_size_pretty(pg_indexes_size('pixel_claims')) AS indexes,
       pg_size_pretty(pg_database_size(current_database())) AS storage`);
  if (!counts.pixels) throw new Error("Seed benchmark pixels before measuring.");

  const { rows: samples } = await pool.query<{ pixel_index: number; drawing_id: string }>(
    `SELECT claim.* FROM generate_series(0, $1, $2) AS sample(start)
     CROSS JOIN LATERAL (SELECT pixel_index, drawing_id FROM pixel_claims
       WHERE expires_at IS NULL AND pixel_index >= sample.start ORDER BY pixel_index LIMIT 1) claim`,
    [COLUMNS * ROWS - 1, Math.floor(COLUMNS * ROWS / 40)]);

  const selections: number[] = [];
  const shares: number[] = [];
  for (const sample of samples) {
    let start = performance.now();
    const selection = await getOwnedPixelSelection(pool, sample.pixel_index);
    selections.push(performance.now() - start);
    assert.ok(selection?.content?.websiteUrl, "Benchmark claims must have public company content");
    start = performance.now();
    const share = await getSharedPurchase(pool, sample.drawing_id);
    shares.push(performance.now() - start);
    assert.ok(share?.pixels.length && share.content?.websiteUrl, "Benchmark shares must resolve branded purchases");
  }

  const pages: number[] = [];
  let cursor: number | null = -1;
  let feedPixels = 0;
  let bytes = 0;
  const feedStart = performance.now();
  while (cursor !== null) {
    const start = performance.now();
    const page = await listConfirmedPixels(pool, cursor);
    pages.push(performance.now() - start);
    feedPixels += page.pixels.length;
    bytes += Buffer.byteLength(JSON.stringify(page));
    assert.ok(page.next === null || page.next > cursor, "Public pagination must advance");
    cursor = page.next;
  }
  const feedMs = Math.round(performance.now() - feedStart);
  assert.equal(feedPixels, counts.pixels);
  console.table([{ ...counts, seedMs, pages: pages.length, feedMiB: (bytes / 1024 ** 2).toFixed(2), feedMs,
    "page p50/p95 ms": timings(pages), "owner p50/p95 ms": timings(selections), "share p50/p95 ms": timings(shares) }]);

  const sample = samples[Math.floor(samples.length / 2)];
  const plans = await Promise.all([
    pool.query(`EXPLAIN (ANALYZE, BUFFERS) SELECT pixel_index, color FROM pixel_claims
      WHERE expires_at IS NULL AND pixel_index > $1 ORDER BY pixel_index LIMIT $2`, [sample.pixel_index, CONFIRMED_PAGE_SIZE + 1]),
    pool.query("EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM pixel_claims WHERE expires_at IS NULL AND pixel_index = $1", [sample.pixel_index]),
    pool.query("EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM pixel_claims WHERE expires_at IS NULL AND drawing_id = $1", [sample.drawing_id])
  ]);
  for (const [index, plan] of plans.entries()) {
    console.log(["Public feed page", "Confirmed pixel lookup", "Claims by drawing"][index]);
    console.log(plan.rows.map((row) => row["QUERY PLAN"]).join("\n"));
  }
  return counts.pixels;
}

async function main() {
  const [command = "run", size, ...extra] = process.argv.slice(2);
  if (extra.length || !["run", "measure", "reset"].includes(command) ||
      (size && (command !== "run" || ![...tiers.map(String), "full", "grid"].includes(size)))) {
    throw new Error("Usage: npm run bench:pixels -- run [100000|250000|500000|750000|full|grid], measure, or reset");
  }
  const connection = benchmarkConnection();
  const pool = new Pool({ connectionString: connection, max: 4, connectionTimeoutMillis: 5000 });
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    const { rows: [{ locked }] } = await client.query("SELECT pg_try_advisory_lock(148900, 3) AS locked");
    if (!locked) throw new Error("Another pixel benchmark is using this database.");
    await initialize(client, connection, command);
    if (command === "reset") {
      await client.query(`TRUNCATE ${tables}`);
      console.log("Cleared the benchmark database and kept its schema and indexes.");
    } else if (command === "measure") {
      await measure(pool, null);
    } else {
      const { rows: [{ occupied }] } = await client.query("SELECT EXISTS (SELECT FROM pixel_claims) OR EXISTS (SELECT FROM owners) AS occupied");
      if (occupied) throw new Error("The benchmark database already contains fixtures. Use reset before another seed.");
      const eligible = size === "grid" ? new Uint8Array(COLUMNS * ROWS).fill(1) : await loadServerPaintEligibility();
      const full = eligible.reduce((sum, value) => sum + value, 0);
      const targets = !size ? [...tiers, full] : [size === "full" || size === "grid" ? full : Number(size)];
      const load = loader(client, benchmarkArtwork(eligible, seed));
      console.log(`Artwork seed ${seed}. ${full.toLocaleString()} cells in ${size === "grid" ? "the full grid" : "current purchase eligibility"}.`);
      let previous = 0;
      for (const target of targets) {
        const milliseconds = await load(target - previous);
        await client.query("ANALYZE pixel_claims, pixel_drawings, owners, pixel_content");
        assert.equal(await measure(pool, milliseconds), target);
        previous = target;
      }
    }
  } finally {
    client?.release(true);
    await pool.end();
  }
}

main().catch((error: Error) => {
  console.error(`Pixel benchmark failed: ${error.message}`);
  process.exitCode = 1;
});
