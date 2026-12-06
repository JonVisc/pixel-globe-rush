import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";
import { parseDrawingPixels } from "@/lib/drawing";
import type { PixelEntry } from "@/lib/drawing";
import { confirmDrawing, DrawingError, getDraft, getSharedPurchase, hasDraftOverlap, holdDrawing, listConfirmedPixels, releaseDrawing, saveDraft } from "@/lib/drawing-store";
import { DRAFT_ACTIVITY_MINUTES } from "@/lib/drawing";
import { findSignedInOwner, linkDrawingOwner } from "@/lib/drawing-owner";
import { editOwnedPixelContent, getOwnedPixelSelection } from "@/lib/pixel-content-store";
import { purchaseShareCode } from "@/lib/purchase-share";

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

async function isolatedDatabase(t: TestContext) {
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
  return pool;
}

async function migrateOwners(pool: Pool) {
  await pool.query(await readFile(new URL("../db/migrations/002-durable-owners.sql", import.meta.url), "utf8"));
}

test("PostgreSQL drafts, competing reservations, expiry, and paid locks are transactional", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);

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

test("existing drafts and paid claims survive the owner migration and sign-in", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  const guest = randomUUID();
  const purchase = randomUUID();
  await pool.query("INSERT INTO pixel_drafts (owner_id, pixels, revision) VALUES ($1, $2, 4)",
    [guest, JSON.stringify(selection(1051))]);
  await pool.query(
    `INSERT INTO pixel_drawings (id, owner_id, pixels, state, expires_at, amount_cents, confirmed_at, payment_reference)
     VALUES ($1, $2, $3, 'confirmed', current_timestamp, 100, current_timestamp, 'legacy-receipt')`,
    [purchase, guest, JSON.stringify(selection(1050))]);
  await pool.query("INSERT INTO pixel_claims (pixel_index, drawing_id, color) VALUES (1050, $1, $2)", [purchase, orange]);

  await migrateOwners(pool);
  const migrated = await getDraft(pool, guest);
  assert.equal(migrated.revision, 4);
  assert.equal(migrated.drawing?.id, purchase);
  assert.deepEqual(migrated.pixels, selection(1051));

  const subject = "clerk:test-new-account";
  const [first, retry] = await Promise.all([linkDrawingOwner(pool, subject, guest), linkDrawingOwner(pool, subject, guest)]);
  assert.deepEqual(first, retry);
  assert.equal(first.id, guest);
  assert.notEqual(first.publicId, first.id);
  assert.deepEqual(await findSignedInOwner(pool, subject), first);
  assert.deepEqual(await getDraft(pool, guest, subject), migrated);
  assert.deepEqual((await getDraft(pool, guest)).pixels, []);
  assert.deepEqual((await getDraft(pool, guest, "clerk:someone-else")).pixels, []);
  await assert.rejects(saveDraft(pool, guest, [], 4), hasCode("owner_mismatch"));
  await assert.rejects(saveDraft(pool, guest, [], 4, "clerk:someone-else"), hasCode("owner_mismatch"));
  await assert.rejects(holdDrawing(pool, guest, selection(1051), 4), hasCode("owner_mismatch"));
  const differentSubject = "clerk:someone-else";
  const differentAccount = await linkDrawingOwner(pool, differentSubject, guest);
  assert.notEqual(differentAccount.id, first.id);
  assert.deepEqual((await getDraft(pool, differentAccount.id, differentSubject)).pixels, []);
  assert.equal((await saveDraft(pool, guest, selection(1052), 4, subject)).revision, 5);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection(1050));
  assert.equal((await confirmDrawing(pool, purchase, "legacy-receipt", 100)).id, purchase);

  const secondBrowser = randomUUID();
  await saveDraft(pool, secondBrowser, selection(1053), 0);
  assert.deepEqual(await linkDrawingOwner(pool, subject, secondBrowser), first);
  assert.deepEqual((await getDraft(pool, guest, subject)).pixels, selection(1052, 1053));
  assert.deepEqual((await getDraft(pool, secondBrowser)).pixels, []);

  const conflict = randomUUID();
  await saveDraft(pool, conflict, [[1053, teal]], 0);
  await assert.rejects(linkDrawingOwner(pool, subject, conflict), hasCode("draft_link_conflict"));
  assert.deepEqual((await getDraft(pool, conflict)).pixels, [[1053, teal]]);
  assert.deepEqual((await getDraft(pool, guest, subject)).pixels, selection(1052, 1053));
});

test("PostgreSQL groups content across purchases and isolates single-pixel and bulk edits", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);
  const subject = "clerk:pixel-editor";
  const editor = await linkDrawingOwner(pool, subject, undefined);
  const first = await holdDrawing(pool, editor.id, selection(1061, 1062), 0, subject);
  assert(first.drawing);
  await confirmDrawing(pool, first.drawing.id, "content-first", 200);
  const otherSubject = "clerk:other-pixel-editor";
  const neighbor = await linkDrawingOwner(pool, otherSubject, undefined);
  const third = await holdDrawing(pool, neighbor.id, selection(1065), 0, otherSubject);
  assert(third.drawing);
  await confirmDrawing(pool, third.drawing.id, "content-other", 100);

  await pool.query(await readFile(new URL("../db/migrations/003-pixel-content.sql", import.meta.url), "utf8"));
  assert.deepEqual(await getOwnedPixelSelection(pool, 1061), {
    ownerPublicId: editor.publicId, content: null, canEdit: false, matching: [1061], other: [1062]
  });

  const draft = await getDraft(pool, editor.id, subject);
  const second = await holdDrawing(pool, editor.id, selection(2011, 2012), draft.revision, subject);
  assert(second.drawing);
  assert.equal(await getSharedPurchase(pool, second.drawing.id), null);
  assert.equal(await getOwnedPixelSelection(pool, 2011, subject), null);
  const coast = { statement: "Coastal spots", websiteUrl: "https://example.com/" };
  await assert.rejects(editOwnedPixelContent(pool, subject, [2011], coast), hasCode("pixel_not_owned"));
  await confirmDrawing(pool, second.drawing.id, "content-second", 200);

  await editOwnedPixelContent(pool, subject, [1061, 1062], coast);
  await editOwnedPixelContent(pool, subject, [2011], coast);
  await editOwnedPixelContent(pool, otherSubject, [1065], coast);
  assert.deepEqual(await getOwnedPixelSelection(pool, 2011, subject), {
    ownerPublicId: editor.publicId, content: coast, canEdit: true, matching: [1061, 1062, 2011], other: [2012],
    shareCode: purchaseShareCode(second.drawing.id)
  });
  const visitor = await getOwnedPixelSelection(pool, 2011, otherSubject);
  assert.equal(visitor?.canEdit, false);
  assert.equal(visitor?.shareCode, undefined);
  assert.deepEqual(await getSharedPurchase(pool, first.drawing.id), { pixels: selection(1061, 1062), content: coast });
  assert.deepEqual(await getSharedPurchase(pool, second.drawing.id), { pixels: selection(2011, 2012), content: coast });
  assert.deepEqual((await pool.query("SELECT count(*)::integer AS count FROM pixel_content WHERE owner_id = $1", [editor.id])).rows, [{ count: 1 }]);

  const changed = { statement: "Single edit", websiteUrl: "" };
  await assert.rejects(editOwnedPixelContent(pool, subject, [1061, 1065], changed), hasCode("pixel_not_owned"));
  assert.deepEqual((await getOwnedPixelSelection(pool, 1061))?.content, coast);
  await editOwnedPixelContent(pool, subject, [1061], changed);
  assert.deepEqual(await getSharedPurchase(pool, first.drawing.id), { pixels: selection(1061, 1062), content: changed });
  assert.deepEqual((await getOwnedPixelSelection(pool, 1061))?.matching, [1061]);
  assert.deepEqual((await getOwnedPixelSelection(pool, 1062))?.matching, [1062, 2011]);

  await editOwnedPixelContent(pool, subject, [1062, 2011], null);
  assert.deepEqual((await getOwnedPixelSelection(pool, 1062))?.matching, [1062]);
  assert.equal((await getOwnedPixelSelection(pool, 2011))?.content, null);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection(1061, 1062, 1065, 2011, 2012));
});

test("PostgreSQL checks only other recent drafts for available pixels in the authenticated buyer's own draft", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);
  const subject = "clerk:overlap-buyer";
  const buyer = await linkDrawingOwner(pool, subject, undefined);
  const other = randomUUID();
  await saveDraft(pool, buyer.id, selection(3010, 3011), 0, subject);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), false);
  await saveDraft(pool, other, [[3011, teal]], 0);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), true);
  assert.equal(await hasDraftOverlap(pool, other), true);
  assert.equal(await hasDraftOverlap(pool, buyer.id), false);
  assert.equal(await hasDraftOverlap(pool, buyer.id, "clerk:wrong-account"), false);

  await pool.query("UPDATE pixel_drafts SET updated_at = statement_timestamp() - make_interval(mins => $2) WHERE owner_id = $1",
    [other, DRAFT_ACTIVITY_MINUTES + 1]);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), false);
  await saveDraft(pool, other, [[3011, teal]], 1);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), true);

  const held = await holdDrawing(pool, other, [[3011, teal]], 2);
  assert(held.drawing);
  await confirmDrawing(pool, held.drawing.id, "overlap-paid-pixel", 100);
  await saveDraft(pool, other, [[3011, teal]], 4);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), false);
  assert.deepEqual((await getDraft(pool, buyer.id, subject)).pixels, selection(3010, 3011));
});
