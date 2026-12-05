import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Pool } from "pg";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";
import { parseDrawingPixels } from "@/lib/drawing";
import type { PixelEntry } from "@/lib/drawing";
import { confirmDrawing, DrawingError, getDraft, holdDrawing, listConfirmedPixels, releaseDrawing, saveDraft } from "@/lib/drawing-store";

test("drawing input rejects duplicate or invalid pixels and sorts the accepted selection", () => {
  assert.deepEqual(parseDrawingPixels([[2, "#FF8B38"], [1, "#123456"]]), [[1, "#123456"], [2, "#ff8b38"]]);
  for (const invalid of [[[2, "#fff"]], [[-1, "#123456"]], [[COLUMNS * ROWS, "#123456"]],
    [[1, "#123456"], [1, "#abcdef"]], [[1.1, "#123456"]], [["2", "#123456"]]]) {
    assert.equal(parseDrawingPixels(invalid), null);
  }
});

const testDatabase = process.env.TEST_DATABASE_URL;
const orange = "#ff8b38";
const teal = "#45aabb";
const selection = (...indices: number[]): PixelEntry[] => indices.map((index) => [index, orange]);

function hasCode(code: string) {
  return (error: unknown) => error instanceof DrawingError && error.code === code;
}

test("PostgreSQL drafts, competing reservations, expiry, and paid locks are transactional", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const admin = new Pool({ connectionString: testDatabase });
  const schema = `pixel_test_${randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: testDatabase, options: `-c search_path=${schema}` });
  t.after(async () => {
    await pool.end();
    try {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  });
  await pool.query(await readFile(new URL("../db/migrations/001-pixel-drawings.sql", import.meta.url), "utf8"));

  const first = randomUUID();
  const second = randomUUID();
  const third = randomUUID();
  const draft = await saveDraft(pool, first, selection(1001, 1002), 0);
  assert.equal(draft.revision, 1);
  assert.deepEqual(await getDraft(pool, first), draft);
  assert.deepEqual((await getDraft(pool, second)).pixels, []);
  await assert.rejects(saveDraft(pool, first, selection(1008), 0), hasCode("stale_draft"));

  const results = await Promise.allSettled([
    holdDrawing(pool, first, selection(1001, 1002), 1),
    holdDrawing(pool, second, selection(1002, 1003), 0)
  ]);
  const wonFirst = results[0].status === "fulfilled";
  const winner = wonFirst ? results[0] : results[1];
  const failed = wonFirst ? results[1] : results[0];
  const winnerId = wonFirst ? first : second;
  const loserId = wonFirst ? second : first;
  const free = wonFirst ? 1003 : 1001;
  assert.equal(winner.status, "fulfilled");
  assert.equal(failed.status, "rejected");
  assert.equal(failed.reason.code, "unavailable_pixels");
  assert.deepEqual(failed.reason.conflicts, [1002]);
  const held = winner.value;
  assert(held.drawing);
  assert.equal(held.drawing.state, "held");
  assert.equal(held.drawing.amountCents, 200);
  assert.equal((await holdDrawing(pool, winnerId, held.pixels, held.revision - 1)).drawing?.id, held.drawing.id);
  await assert.rejects(saveDraft(pool, winnerId, [], held.revision), hasCode("active_hold"));
  await assert.rejects(releaseDrawing(pool, loserId, held.drawing.id), hasCode("hold_not_found"));
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);

  const independent = await holdDrawing(pool, third, [[free, teal]], 0);
  assert(independent.drawing);
  await assert.rejects(confirmDrawing(pool, held.drawing.id, "receipt-a", 100), hasCode("wrong_amount"));
  const receipt = await confirmDrawing(pool, held.drawing.id, "receipt-a", 200);
  assert.equal(receipt.state, "confirmed");
  assert.deepEqual(await confirmDrawing(pool, held.drawing.id, "receipt-a", 200), receipt);
  assert.deepEqual((await getDraft(pool, winnerId)).pixels, []);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, held.pixels);
  await assert.rejects(releaseDrawing(pool, winnerId, held.drawing.id), hasCode("confirmed"));
  await assert.rejects(confirmDrawing(pool, independent.drawing.id, "receipt-a", 100), hasCode("payment_reused"));
  assert.equal((await getDraft(pool, third)).drawing?.state, "held");
  await assert.rejects(holdDrawing(pool, loserId, selection(1002), wonFirst ? 0 : 1), hasCode("unavailable_pixels"));

  await pool.query("UPDATE pixel_claims SET expires_at = clock_timestamp() - interval '1 minute' WHERE drawing_id = $1", [independent.drawing.id]);
  await pool.query("UPDATE pixel_drawings SET expires_at = clock_timestamp() - interval '1 minute' WHERE id = $1", [independent.drawing.id]);
  assert.equal((await getDraft(pool, third)).drawing?.state, "expired");
  const recycled = await holdDrawing(pool, loserId, selection(free), wonFirst ? 0 : 1);
  assert(recycled.drawing);
  await assert.rejects(confirmDrawing(pool, independent.drawing.id, "receipt-b", 100), hasCode("inactive_hold"));
  assert.equal((await releaseDrawing(pool, loserId, recycled.drawing.id)).drawing?.state, "released");
  assert.equal((await holdDrawing(pool, third, [[free, teal]], independent.revision)).drawing?.state, "held");
});
