import type { Pool } from "pg";
import { DrawingError } from "@/lib/drawing-errors";
import type { OwnedPixelSelection, PixelContent } from "@/lib/pixel-content";
import { transaction } from "@/lib/postgres";
import { purchaseShareCode } from "@/lib/purchase-share";

export async function getOwnedPixelSelection(pool: Pool, index: number, subject?: string) {
  const { rows: [selection] } = await pool.query<OwnedPixelSelection & { share_id: string | null }>(
    `WITH selected AS (
       SELECT drawing.id, drawing.owner_id, owner.public_id, owner.auth_subject, claim.content_id,
              content.statement, content.website_url
       FROM pixel_claims claim
       JOIN pixel_drawings drawing ON drawing.id = claim.drawing_id AND drawing.state = 'confirmed'
       JOIN owners owner ON owner.id = drawing.owner_id
       LEFT JOIN pixel_content content ON content.id = claim.content_id AND content.owner_id = owner.id
       WHERE claim.pixel_index = $1 AND claim.expires_at IS NULL
     )
     SELECT selected.public_id AS "ownerPublicId",
            COALESCE(selected.auth_subject = $2, false) AS "canEdit",
            CASE WHEN selected.auth_subject = $2 THEN selected.id END AS share_id,
            CASE WHEN selected.statement IS NOT NULL THEN
              jsonb_build_object('statement', selected.statement, 'websiteUrl', selected.website_url)
            END AS content,
            highlighted.matching, highlighted.other
     FROM selected
     CROSS JOIN LATERAL (
       SELECT COALESCE(array_agg(pixel_index ORDER BY pixel_index) FILTER (WHERE matches), '{}') AS matching,
              COALESCE(array_agg(pixel_index ORDER BY pixel_index) FILTER (WHERE NOT matches), '{}') AS other
       FROM (
         SELECT claim.pixel_index, COALESCE(claim.content_id = selected.content_id, false)
                OR claim.pixel_index = $1 AS matches
         FROM pixel_drawings drawing
         JOIN pixel_claims claim ON claim.drawing_id = drawing.id AND claim.expires_at IS NULL
         WHERE drawing.owner_id = selected.owner_id AND drawing.state = 'confirmed'
       ) pixels
     ) highlighted`, [index, subject ?? null]);
  if (!selection) return null;
  const { share_id, ...publicSelection } = selection;
  return share_id ? { ...publicSelection, shareCode: purchaseShareCode(share_id) } : publicSelection;
}

export async function editOwnedPixelContent(pool: Pool, subject: string, indices: number[], content: PixelContent | null) {
  return transaction(pool, async (client) => {
    const { rows: [owner] } = await client.query<{ id: string }>(
      "SELECT id FROM owners WHERE auth_subject = $1 FOR UPDATE", [subject]);
    if (!owner) throw new DrawingError(403, "pixel_not_owned", "You can edit content only on pixels you own.");

    const claims = await client.query(
      `SELECT claim.pixel_index FROM pixel_claims claim
       JOIN pixel_drawings drawing ON drawing.id = claim.drawing_id
       WHERE claim.pixel_index = ANY($1::integer[]) AND claim.expires_at IS NULL
         AND drawing.owner_id = $2 AND drawing.state = 'confirmed'
       ORDER BY claim.pixel_index FOR UPDATE OF claim`, [indices, owner.id]);
    if (claims.rowCount !== indices.length) {
      throw new DrawingError(403, "pixel_not_owned", "You can edit content only on pixels you own.");
    }

    let contentId = null;
    if (content) {
      const { rows: [assignment] } = await client.query<{ id: string }>(
        `INSERT INTO pixel_content (owner_id, statement, website_url) VALUES ($1, $2, $3)
         ON CONFLICT (owner_id, statement, website_url) DO UPDATE SET statement = EXCLUDED.statement
         RETURNING id`, [owner.id, content.statement, content.websiteUrl]);
      contentId = assignment.id;
    }
    await client.query("UPDATE pixel_claims SET content_id = $1 WHERE pixel_index = ANY($2::integer[])", [contentId, indices]);
  });
}
