import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";
import { parseDrawingPixels } from "@/lib/drawing";
import type { PixelEntry } from "@/lib/drawing";
import { hasCode } from "@/tests/drawing-error";
import { confirmDrawing, getDraft, getSharedPurchase, hasDraftOverlap, holdDrawing, listConfirmedPixels, listDraftPreviews, releaseDrawing, saveDraft } from "@/lib/drawing-store";
import { DRAFT_ACTIVITY_MINUTES } from "@/lib/drawing";
import { findSignedInOwner, linkDrawingOwner } from "@/lib/drawing-owner";
import { editOwnedPixelContent, getOwnedPixelSelection } from "@/lib/pixel-content-store";
import { purchaseShareCode } from "@/lib/purchase-share";
import { cancelCheckout, completeCheckout, recordPaymentReview, startCheckout } from "@/lib/checkout-store";
import { simulatedPayments } from "@/lib/simulated-payments";
import { readPixelManifest } from "@/lib/pixel-feed-cache";
import { loadServerPaintInventory } from "@/lib/server-paint-eligibility";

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

async function migrateCheckout(pool: Pool) {
  for (const name of ["003-pixel-content.sql", "004-simulated-checkout.sql"]) {
    await pool.query(await readFile(new URL(`../db/migrations/${name}`, import.meta.url), "utf8"));
  }
}

test("pixel inventory counts confirmed claims and removes only eligible pixels from the remaining total", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);
  const { total, eligible } = await loadServerPaintInventory();
  assert.deepEqual((await readPixelManifest(pool)).inventory, { purchased: 0, remaining: total });

  const land = 389 * COLUMNS + 1490;
  const water = eligible.indexOf(0);
  assert.equal(eligible[land], 1);
  assert.equal(eligible[land + 1], 1);
  const paid = await holdDrawing(pool, randomUUID(), selection(land, water), 0);
  assert(paid.drawing);
  await confirmDrawing(pool, paid.drawing.id, "inventory-fixture", 200);
  await holdDrawing(pool, randomUUID(), selection(land + 1), 0);

  assert.deepEqual((await readPixelManifest(pool)).inventory, { purchased: 2, remaining: total - 1 });
});

test("simulated checkouts compete at capture with one charge, no partial claims, and a preserved losing draft", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);
  await migrateCheckout(pool);
  const provider = simulatedPayments(pool);
  const first = { owner: randomUUID() };
  const second = { owner: randomUUID() };
  const pixel = 389 * COLUMNS + 1490;
  const selected = [selection(pixel, pixel + 1), selection(pixel + 1, pixel + 2)];
  await saveDraft(pool, first.owner, selected[0], 0);
  await saveDraft(pool, second.owner, selected[1], 0);
  const a = await startCheckout(pool, provider, first, randomUUID(), 1);
  const b = await startCheckout(pool, provider, second, randomUUID(), 1);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM pixel_claims")).rows[0].count, 0);
  assert.deepEqual(await startCheckout(pool, provider, first, a.id, 1), a);
  await assert.rejects(completeCheckout(pool, provider, second, a.id), hasCode("checkout_not_found"));

  const results = await Promise.all([
    completeCheckout(pool, provider, first, a.id), completeCheckout(pool, provider, second, b.id)
  ]);
  const winner = results.findIndex(({ status }) => status === "succeeded");
  assert(winner >= 0);
  const loser = 1 - winner;
  assert.equal(results[loser].failure, "unavailable_pixels");
  assert.deepEqual((await getDraft(pool, [first, second][winner].owner)).pixels, []);
  assert.deepEqual((await getDraft(pool, [first, second][loser].owner)).pixels, selected[loser]);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selected[winner]);
  assert.deepEqual((await pool.query("SELECT state, count(*)::int AS count FROM simulated_payments GROUP BY state ORDER BY state")).rows,
    [{ state: "cancelled", count: 1 }, { state: "captured", count: 1 }]);
  assert.equal((await completeCheckout(pool, provider, [first, second][winner], results[winner].id)).status, "succeeded");
  assert.equal((await getDraft(pool, [first, second][winner].owner)).revision, 2);
});

test("a later checkout cannot repurchase a confirmed pixel or claim the rest of a mixed selection", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);
  await migrateCheckout(pool);
  const provider = simulatedPayments(pool);
  const buyer = { owner: randomUUID() };
  const other = { owner: randomUUID() };
  const free = 389 * COLUMNS + 1490;
  const purchased = free + 1;
  const original = await saveDraft(pool, buyer.owner, selection(purchased), 0);
  const first = await startCheckout(pool, provider, buyer, randomUUID(), original.revision);
  assert.equal((await completeCheckout(pool, provider, buyer, first.id)).status, "succeeded");
  const owner = await getOwnedPixelSelection(pool, purchased);
  assert.ok(owner);

  for (const contender of [other, buyer]) {
    const mixed: PixelEntry[] = [[free, teal], [purchased, teal]];
    const current = await getDraft(pool, contender.owner);
    const draft = await saveDraft(pool, contender.owner, mixed, current.revision);
    const retry = await startCheckout(pool, provider, contender, randomUUID(), draft.revision);
    const result = await completeCheckout(pool, provider, contender, retry.id);

    assert.equal(result.status, "cancelled");
    assert.equal(result.failure, "unavailable_pixels");
    assert.equal((await provider.read(retry))?.state, "cancelled");
    assert.deepEqual((await getDraft(pool, contender.owner)).pixels, mixed);
    assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection(purchased));
    assert.deepEqual(await getOwnedPixelSelection(pool, purchased), owner);
    assert.equal((await pool.query("SELECT 1 FROM pixel_claims WHERE pixel_index = $1", [free])).rowCount, 0);
  }

  assert.equal((await provider.read(first))?.state, "captured");
});

test("simulated checkout reconciles interruption, declines, and edits without publishing unverified claims", {
  skip: !testDatabase && "Set TEST_DATABASE_URL to exercise a real PostgreSQL database"
}, async (t) => {
  const pool = await isolatedDatabase(t);
  await migrateOwners(pool);
  const legacy = { owner: randomUUID() };
  const old = await holdDrawing(pool, legacy.owner, selection(1050), 0);
  assert(old.drawing);
  await confirmDrawing(pool, old.drawing.id, "legacy-confirmed", 100);
  await migrateCheckout(pool);
  const provider = simulatedPayments(pool);
  const buyer = { owner: randomUUID() };
  const other = { owner: randomUUID() };
  const pixel = 389 * COLUMNS + 1490;
  const original = selection(pixel, pixel + 1);
  await saveDraft(pool, buyer.owner, original, 0);

  const cancellation = await startCheckout(pool, provider, buyer, randomUUID(), 1);
  await provider.authorize(cancellation);
  assert.equal((await cancelCheckout(pool, provider, buyer, cancellation.id)).status, "cancelled");
  assert.equal((await provider.read(cancellation))?.state, "cancelled");
  const stale = await startCheckout(pool, provider, buyer, randomUUID(), 1);
  const update = await saveDraft(pool, buyer.owner, original, 1);
  assert.equal((await completeCheckout(pool, provider, buyer, stale.id)).failure, "stale_draft");
  assert.deepEqual((await getDraft(pool, buyer.owner)).pixels, original);

  const decline = await startCheckout(pool, provider, buyer, randomUUID(), update.revision);
  assert.equal((await completeCheckout(pool, simulatedPayments(pool, "declined"), buyer, decline.id)).status, "declined");
  assert.deepEqual((await getDraft(pool, buyer.owner)).pixels, original);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection(1050));

  const interrupted = await startCheckout(pool, provider, buyer, randomUUID(), update.revision);
  assert.equal((await completeCheckout(pool, simulatedPayments(pool, "interrupted_before_capture"), buyer, interrupted.id)).status, "capture_pending");
  assert.equal((await provider.read(interrupted))?.state, "authorized");
  assert.equal((await getDraft(pool, buyer.owner)).drawing?.state, "securing");
  assert.equal(await getSharedPurchase(pool, interrupted.drawingId), null);
  await assert.rejects(cancelCheckout(pool, provider, buyer, interrupted.id), hasCode("checkout_securing"));
  await assert.rejects(saveDraft(pool, buyer.owner, [], update.revision), hasCode("checkout_securing"));
  await saveDraft(pool, other.owner, selection(pixel), 0);
  const overlap = await startCheckout(pool, provider, other, randomUUID(), 1);
  assert.equal((await completeCheckout(pool, provider, other, overlap.id)).failure, "unavailable_pixels");

  assert.equal((await completeCheckout(pool, simulatedPayments(pool, "interrupted_after_capture"), buyer, interrupted.id)).status, "capture_pending");
  assert.equal((await provider.read(interrupted))?.state, "captured");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection(1050));
  await assert.rejects(completeCheckout(pool, {
    ...provider,
    async read(order) {
      const payment = await provider.read(order);
      return payment ? { ...payment, amountCents: payment.amountCents + 1 } : null;
    }
  }, buyer, interrupted.id), hasCode("payment_mismatch"));
  assert.equal(await getSharedPurchase(pool, interrupted.drawingId), null);
  assert.equal((await completeCheckout(pool, simulatedPayments(pool), buyer, interrupted.id)).status, "succeeded");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection(1050, pixel, pixel + 1));

  assert.equal(await recordPaymentReview(pool, provider, interrupted.id, "refund-1", "refund_review"), true);
  assert.equal(await recordPaymentReview(pool, provider, interrupted.id, "refund-1", "refund_review"), false);
  assert.equal(await recordPaymentReview(pool, provider, interrupted.id, "dispute-2", "dispute_review"), true);
  assert.equal((await getDraft(pool, buyer.owner)).drawing?.state, "confirmed");
  assert.equal(await getSharedPurchase(pool, interrupted.drawingId).then((purchase) => purchase?.pixels.length), 2);
  await assert.rejects(holdDrawing(pool, other.owner, selection(pixel), 1), hasCode("unavailable_pixels"));
});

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
  await pool.query(await readFile(new URL("../db/migrations/007-active-drafts.sql", import.meta.url), "utf8"));
  const subject = "clerk:overlap-buyer";
  const buyer = await linkDrawingOwner(pool, subject, undefined);
  const other = randomUUID();
  await saveDraft(pool, buyer.id, selection(3010, 3011), 0, subject);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), false);
  await saveDraft(pool, other, [[3011, teal]], 0);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), true);
  assert.equal(await hasDraftOverlap(pool, other), true);
  assert.deepEqual(await listDraftPreviews(pool, buyer.id), [[3011, teal]]);
  assert.deepEqual(await listDraftPreviews(pool, other), selection(3010, 3011));
  assert.equal(await hasDraftOverlap(pool, buyer.id), false);
  assert.equal(await hasDraftOverlap(pool, buyer.id, "clerk:wrong-account"), false);

  await pool.query("UPDATE pixel_drafts SET updated_at = statement_timestamp() - make_interval(mins => $2) WHERE owner_id = $1",
    [other, DRAFT_ACTIVITY_MINUTES + 1]);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), false);
  assert.deepEqual(await listDraftPreviews(pool, buyer.id), []);
  await saveDraft(pool, other, [[3011, teal]], 1);
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), true);

  const held = await holdDrawing(pool, other, [[3011, teal]], 2);
  assert(held.drawing);
  await confirmDrawing(pool, held.drawing.id, "overlap-paid-pixel", 100);
  await saveDraft(pool, other, [[3011, teal]], 4);
  assert.deepEqual(await listDraftPreviews(pool, randomUUID()), selection(3010));
  assert.equal(await hasDraftOverlap(pool, buyer.id, subject), false);
  assert.deepEqual((await getDraft(pool, buyer.id, subject)).pixels, selection(3010, 3011));
});
