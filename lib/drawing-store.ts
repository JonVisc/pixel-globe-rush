import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { CONFIRMED_PAGE_SIZE, DRAFT_ACTIVITY_MINUTES, HOLD_MINUTES, PREVIEW_PIXEL_LIMIT } from "@/lib/drawing";
import type { DraftState, Drawing, PixelEntry } from "@/lib/drawing";
import { activeHoldError, DrawingError, expectRevision } from "@/lib/drawing-errors";
import { PIXEL_PRICE_CENTS } from "@/lib/pixel-paint";
import { transaction } from "@/lib/postgres";
import type { SharedPurchase } from "@/lib/purchase-share";

type DraftRow = { pixels: PixelEntry[]; revision: number };
type DrawingRow = {
  id: string;
  state: Drawing["state"];
  expires_at: Date | null;
  amount_cents: number;
  pixels: PixelEntry[];
  payment_reference: string | null;
};
type DraftWithDrawing = DraftRow & { drawing: Drawing | null };
type Database = Pool | PoolClient;

const DRAWING_COLUMNS = `id, expires_at, amount_cents, pixels, payment_reference,
  CASE WHEN state = 'held' AND expires_at <= clock_timestamp() THEN 'expired' ELSE state END AS state`;

function describeDrawing(row: DrawingRow): Drawing {
  return { id: row.id, state: row.state, expiresAt: row.expires_at?.toISOString() ?? null, amountCents: row.amount_cents, count: row.pixels.length };
}

async function readLatest(database: Database, owner: string) {
  const { rows } = await database.query<DrawingRow>(
    `SELECT ${DRAWING_COLUMNS} FROM pixel_drawings
     WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [owner]);
  return rows[0];
}

export async function lockDraft(client: PoolClient, owner: string) {
  await client.query("INSERT INTO pixel_drafts (owner_id) VALUES ($1) ON CONFLICT DO NOTHING", [owner]);
  const { rows } = await client.query<DraftRow>("SELECT pixels, revision FROM pixel_drafts WHERE owner_id = $1 FOR UPDATE", [owner]);
  return rows[0];
}

export async function authorizeWrite(client: PoolClient, owner: string, subject?: string) {
  if (!subject) await client.query("INSERT INTO owners (id) VALUES ($1) ON CONFLICT DO NOTHING", [owner]);
  const { rows: [record] } = await client.query<{ auth_subject: string | null }>(
    "SELECT auth_subject FROM owners WHERE id = $1 FOR UPDATE", [owner]);
  if (!record || record.auth_subject !== (subject ?? null)) {
    throw new DrawingError(403, "owner_mismatch", "Reload the page to open your current draft.");
  }
}

export async function writeDraft(client: PoolClient, owner: string, pixels: PixelEntry[]) {
  const { rows } = await client.query<DraftRow>(
    `UPDATE pixel_drafts SET pixels = $2::jsonb, revision = revision + 1, updated_at = clock_timestamp()
     WHERE owner_id = $1 RETURNING pixels, revision`, [owner, JSON.stringify(pixels)]);
  return rows[0];
}

export async function getDraft(pool: Pool, owner: string, subject?: string): Promise<DraftState> {
  const { rows } = await pool.query<DraftWithDrawing>(
    `SELECT COALESCE(draft.pixels, '[]'::jsonb) AS pixels, COALESCE(draft.revision, 0) AS revision,
       (SELECT jsonb_build_object(
          'id', drawing.id,
          'state', CASE WHEN drawing.state = 'held' AND drawing.expires_at <= clock_timestamp()
                        THEN 'expired' ELSE drawing.state END,
          'expiresAt', drawing.expires_at,
          'amountCents', drawing.amount_cents,
          'count', jsonb_array_length(drawing.pixels)
        )
        FROM pixel_drawings drawing WHERE drawing.owner_id = owner.id
        ORDER BY drawing.created_at DESC, drawing.id DESC LIMIT 1) AS drawing
     FROM owners owner LEFT JOIN pixel_drafts draft ON draft.owner_id = owner.id
     WHERE owner.id = $1 AND owner.auth_subject IS NOT DISTINCT FROM $2`, [owner, subject ?? null]);
  return { enabled: true, ...(rows[0] ?? { pixels: [], revision: 0, drawing: null }) };
}

export async function listDraftPreviews(pool: Pool, owner: string): Promise<PixelEntry[]> {
  const { rows } = await pool.query<{ pixel_index: number; color: string }>(
    `WITH recent AS MATERIALIZED (
       SELECT (entry->>0)::integer AS pixel_index, entry->>1 AS color, draft.updated_at, draft.owner_id
       FROM pixel_drafts draft
       CROSS JOIN LATERAL jsonb_array_elements(draft.pixels) AS entry
       WHERE draft.owner_id <> $1 AND draft.pixels <> '[]'::jsonb
         AND draft.updated_at >= statement_timestamp() - make_interval(mins => $2)
       ORDER BY draft.updated_at DESC, draft.owner_id
       LIMIT $3
     )
     SELECT pixel_index, color FROM recent
     WHERE NOT EXISTS (
       SELECT 1 FROM pixel_claims claim WHERE claim.pixel_index = recent.pixel_index AND claim.expires_at IS NULL
     )
     ORDER BY updated_at DESC, owner_id`, [owner, DRAFT_ACTIVITY_MINUTES, PREVIEW_PIXEL_LIMIT]);
  return rows.map(({ pixel_index, color }) => [pixel_index, color]);
}

export async function hasDraftOverlap(pool: Pool, owner: string, subject?: string) {
  const { rows: [result] } = await pool.query<{ overlap: boolean }>(
    `WITH requested AS MATERIALIZED (
       SELECT (entry->>0)::integer AS pixel_index
       FROM pixel_drafts draft
       JOIN owners owner ON owner.id = draft.owner_id
       CROSS JOIN LATERAL jsonb_array_elements(draft.pixels) AS entry
       WHERE draft.owner_id = $1 AND owner.auth_subject IS NOT DISTINCT FROM $2
         AND NOT EXISTS (
           SELECT 1 FROM pixel_claims claim
           WHERE claim.pixel_index = (entry->>0)::integer AND claim.expires_at IS NULL
         )
     )
     SELECT EXISTS (
       SELECT 1
       FROM pixel_drafts other
       CROSS JOIN LATERAL jsonb_array_elements(other.pixels) AS entry
       WHERE other.owner_id <> $1
         AND other.updated_at >= statement_timestamp() - make_interval(mins => $3)
         AND (entry->>0)::integer IN (SELECT pixel_index FROM requested)
     ) AS overlap`, [owner, subject ?? null, DRAFT_ACTIVITY_MINUTES]);
  return result.overlap;
}

export function saveDraft(pool: Pool, owner: string, pixels: PixelEntry[], revision: number, subject?: string): Promise<DraftState> {
  return transaction(pool, async (client) => {
    await authorizeWrite(client, owner, subject);
    const draft = await lockDraft(client, owner);
    expectRevision(draft, revision);
    const latest = await readLatest(client, owner);
    if (latest?.state === "held") throw activeHoldError();
    if (latest?.state === "securing") throw new DrawingError(409, "checkout_securing", "Wait for payment to finish before editing the draft.");
    return { enabled: true, ...await writeDraft(client, owner, pixels), drawing: latest ? describeDrawing(latest) : null };
  });
}

export function holdDrawing(pool: Pool, owner: string, pixels: PixelEntry[], revision: number, subject?: string): Promise<DraftState> {
  if (!pixels.length) throw new DrawingError(400, "empty_drawing", "Paint at least one pixel before placing a hold.");
  return transaction(pool, async (client) => {
    await authorizeWrite(client, owner, subject);
    const draft = await lockDraft(client, owner);
    const latest = await readLatest(client, owner);
    if (latest?.state === "held") {
      if (JSON.stringify(latest.pixels) !== JSON.stringify(pixels)) throw activeHoldError();
      return { enabled: true, ...draft, drawing: describeDrawing(latest) };
    }
    expectRevision(draft, revision);

    const id = randomUUID();
    const { rows } = await client.query<DrawingRow>(
      `INSERT INTO pixel_drawings (id, owner_id, pixels, expires_at, amount_cents)
       VALUES ($1, $2, $3::jsonb, clock_timestamp() + make_interval(mins => $4), $5)
       RETURNING ${DRAWING_COLUMNS}`,
      [id, owner, JSON.stringify(pixels), HOLD_MINUTES, pixels.length * PIXEL_PRICE_CENTS]);

    const { rows: acquired } = await client.query<{ pixel_index: number }>(
      `INSERT INTO pixel_claims (pixel_index, color, drawing_id, expires_at)
       SELECT selected.pixel_index, selected.color, drawing.id, drawing.expires_at
       FROM unnest($1::integer[], $2::text[]) AS selected(pixel_index, color)
       CROSS JOIN pixel_drawings drawing WHERE drawing.id = $3
       ORDER BY selected.pixel_index
       ON CONFLICT (pixel_index) DO UPDATE SET
         color = EXCLUDED.color, drawing_id = EXCLUDED.drawing_id, expires_at = EXCLUDED.expires_at
       WHERE pixel_claims.expires_at <= clock_timestamp()
       RETURNING pixel_index`, [pixels.map(([index]) => index), pixels.map(([, color]) => color), id]);
    if (acquired.length !== pixels.length) {
      const acquiredIndices = new Set(acquired.map(({ pixel_index }) => pixel_index));
      const conflicts = pixels.filter(([index]) => !acquiredIndices.has(index)).map(([index]) => index);
      throw new DrawingError(409, "unavailable_pixels", "Some pixels are held or already owned. No pixels were reserved.", conflicts);
    }

    return { enabled: true, ...await writeDraft(client, owner, pixels), drawing: describeDrawing(rows[0]) };
  });
}

async function lockClaims(client: PoolClient, id: string) {
  await client.query("SELECT pixel_index FROM pixel_claims WHERE drawing_id = $1 ORDER BY pixel_index FOR UPDATE", [id]);
}

export function releaseDrawing(pool: Pool, owner: string, id: string, subject?: string): Promise<DraftState> {
  return transaction(pool, async (client) => {
    await authorizeWrite(client, owner, subject);
    const draft = await lockDraft(client, owner);
    const drawing = await readLatest(client, owner);
    if (drawing?.id !== id) throw new DrawingError(404, "hold_not_found", "This hold was not found.");
    if (drawing.state === "confirmed") throw new DrawingError(409, "confirmed", "Confirmed pixels are permanently locked.");
    if (drawing.state === "held" || drawing.state === "expired") {
      await lockClaims(client, id);
      await client.query("DELETE FROM pixel_claims WHERE drawing_id = $1 AND expires_at IS NOT NULL", [id]);
      await client.query("UPDATE pixel_drawings SET state = 'released' WHERE id = $1", [id]);
      drawing.state = "released";
    }
    return { enabled: true, ...draft, drawing: describeDrawing(drawing) };
  });
}

export async function confirmDrawing(pool: Pool, id: string, reference: string, amountCents: number): Promise<Drawing> {
  try {
    return await transaction(pool, async (client) => {
      const { rows: owners } = await client.query<{ owner_id: string }>("SELECT owner_id FROM pixel_drawings WHERE id = $1", [id]);
      const owner = owners[0]?.owner_id;
      if (!owner) throw new DrawingError(404, "hold_not_found", "This hold was not found.");
      await client.query("SELECT id FROM owners WHERE id = $1 FOR UPDATE", [owner]);
      const { rows } = await client.query<DrawingRow>(`SELECT ${DRAWING_COLUMNS} FROM pixel_drawings WHERE id = $1`, [id]);
      const drawing = rows[0];
      if (drawing.amount_cents !== amountCents) throw new DrawingError(409, "wrong_amount", "Payment does not match the held drawing total.");
      if (drawing.state === "confirmed" && drawing.payment_reference === reference) return describeDrawing(drawing);
      if (drawing.state !== "held") throw new DrawingError(409, "inactive_hold", "This drawing no longer has an active hold.");

      await lockDraft(client, owner);
      await lockClaims(client, id);
      const { rows: confirmed } = await client.query<DrawingRow>(
        `UPDATE pixel_drawings SET state = 'confirmed', confirmed_at = clock_timestamp(), payment_reference = $2
         WHERE id = $1 AND expires_at > clock_timestamp() RETURNING ${DRAWING_COLUMNS}`, [id, reference]);
      if (!confirmed.length) throw new DrawingError(409, "inactive_hold", "This drawing no longer has an active hold.");
      const locked = await client.query("UPDATE pixel_claims SET expires_at = NULL WHERE drawing_id = $1", [id]);
      if (locked.rowCount !== drawing.pixels.length) throw new DrawingError(409, "inactive_hold", "This drawing no longer holds all of its pixels.");
      await writeDraft(client, owner, []);
      return describeDrawing(confirmed[0]);
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      throw new DrawingError(409, "payment_reused", "This payment reference was already used.");
    }
    throw error;
  }
}

export async function listConfirmedPixels(pool: Pool, after: number) {
  const { rows } = await pool.query<{ pixel_index: number; color: string }>(
    `SELECT pixel_index, color FROM pixel_claims
     WHERE expires_at IS NULL AND pixel_index > $1 ORDER BY pixel_index LIMIT $2`, [after, CONFIRMED_PAGE_SIZE + 1]);
  const page = rows.slice(0, CONFIRMED_PAGE_SIZE);
  const pixels: PixelEntry[] = page.map(({ pixel_index, color }) => [pixel_index, color]);
  return { pixels, next: rows.length > CONFIRMED_PAGE_SIZE ? page[page.length - 1].pixel_index : null };
}

export async function getSharedPurchase(pool: Pool, id: string): Promise<SharedPurchase | null> {
  const { rows: [purchase] } = await pool.query<SharedPurchase>(
    `WITH published AS (
       SELECT claim.pixel_index, claim.color, content.statement, content.website_url
       FROM pixel_drawings drawing
       JOIN pixel_claims claim ON claim.drawing_id = drawing.id
       LEFT JOIN pixel_content content ON content.id = claim.content_id AND content.owner_id = drawing.owner_id
       WHERE drawing.id = $1 AND drawing.state = 'confirmed' AND claim.expires_at IS NULL
     )
     SELECT jsonb_agg(jsonb_build_array(pixel_index, color) ORDER BY pixel_index) AS pixels,
            (SELECT jsonb_build_object('statement', statement, 'websiteUrl', website_url)
             FROM published WHERE statement IS NOT NULL
             GROUP BY statement, website_url
             ORDER BY (statement <> '') DESC, count(*) DESC, min(pixel_index) LIMIT 1) AS content
     FROM published HAVING count(*) > 0`, [id]);
  return purchase ?? null;
}
