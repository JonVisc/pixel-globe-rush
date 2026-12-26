import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { MAX_DRAWING_PIXELS } from "@/lib/drawing";
import type { PixelEntry } from "@/lib/drawing";
import { DrawingError } from "@/lib/drawing-errors";
import { transaction } from "@/lib/postgres";

type Owner = { id: string; publicId: string };
type OwnerRow = Owner & { authSubject: string | null };

export async function findSignedInOwner(pool: Pool, subject: string) {
  const { rows } = await pool.query<Owner>("SELECT id, public_id AS \"publicId\" FROM owners WHERE auth_subject = $1", [subject]);
  return rows[0];
}

export async function isLinkedOwner(pool: Pool, id: string) {
  const result = await pool.query("SELECT 1 FROM owners WHERE id = $1 AND auth_subject IS NOT NULL", [id]);
  return Boolean(result.rowCount);
}

export function linkDrawingOwner(pool: Pool, subject: string, guestId: string | undefined) {
  return transaction(pool, async (client): Promise<Owner & { draftLinkPending?: true }> => {
    // A subject can sign in from two browsers before its owner row exists.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [subject]);
    const { rows: [account] } = await client.query<Owner>(
      "SELECT id, public_id AS \"publicId\" FROM owners WHERE auth_subject = $1", [subject]);
    const guest = guestId ?? randomUUID();
    await client.query("INSERT INTO owners (id) VALUES ($1) ON CONFLICT DO NOTHING", [guest]);
    const { rows: locked } = await client.query<OwnerRow>(
      `SELECT id, public_id AS "publicId", auth_subject AS "authSubject"
       FROM owners WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [[guest, ...(account ? [account.id] : [])]]);
    const anonymous = locked.find((owner) => owner.id === guest && owner.authSubject === null);

    if (!account) {
      if (anonymous) {
        await client.query("UPDATE owners SET auth_subject = $2 WHERE id = $1", [guest, subject]);
        return { id: anonymous.id, publicId: anonymous.publicId };
      }
      const { rows: [created] } = await client.query<Owner>(
        'INSERT INTO owners (id, auth_subject) VALUES ($1, $2) RETURNING id, public_id AS "publicId"',
        [randomUUID(), subject]);
      return created;
    }
    if (!anonymous) return account;

    const { rows: drafts } = await client.query<{ owner_id: string; pixels: PixelEntry[] }>(
      "SELECT owner_id, pixels FROM pixel_drafts WHERE owner_id = ANY($1::uuid[])", [[guest, account.id]]);
    const guestPixels = drafts.find((draft) => draft.owner_id === guest)?.pixels ?? [];
    const { rows: [guestHistory] } = await client.query("SELECT 1 FROM pixel_drawings WHERE owner_id = $1 LIMIT 1", [guest]);
    if (!guestPixels.length && !guestHistory) return account;

    const { rows: activeDrawings } = await client.query<{ owner_id: string }>(
      `SELECT DISTINCT owner_id FROM pixel_drawings WHERE owner_id = ANY($1::uuid[])
       AND ((state = 'held' AND expires_at > clock_timestamp()) OR state IN ('checkout', 'securing'))`, [[guest, account.id]]);
    if (activeDrawings.some(({ owner_id }) => owner_id === account.id)) {
      return { ...account, draftLinkPending: true };
    }
    if (activeDrawings.length) {
      throw new DrawingError(409, "active_link_hold", "A drawing is on hold. Finish or release it before combining drafts.");
    }

    const accountPixels = drafts.find((draft) => draft.owner_id === account.id)?.pixels ?? [];
    const merged = new Map(accountPixels);
    for (const [index, color] of guestPixels) {
      if (merged.has(index) && merged.get(index) !== color) {
        throw new DrawingError(409, "draft_link_conflict", "Your account and browser drafts use different colors on the same pixels. Sign out to edit the browser draft before combining them.");
      }
      merged.set(index, color);
    }
    if (merged.size > MAX_DRAWING_PIXELS) {
      throw new DrawingError(409, "draft_link_limit", "The combined draft is too large. Sign out to trim the browser draft before combining them.");
    }

    if (guestPixels.length) {
      await client.query(
        `INSERT INTO pixel_drafts (owner_id, pixels, revision) VALUES ($1, $2, 1)
         ON CONFLICT (owner_id) DO UPDATE SET pixels = EXCLUDED.pixels,
           revision = pixel_drafts.revision + 1, updated_at = clock_timestamp()`,
        [account.id, JSON.stringify([...merged].sort(([a], [b]) => a - b))]);
    }
    await client.query("UPDATE pixel_drawings SET owner_id = $1 WHERE owner_id = $2", [account.id, guest]);
    await client.query("DELETE FROM pixel_drafts WHERE owner_id = $1", [guest]);
    return account;
  });
}
