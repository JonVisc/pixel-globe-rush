import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { NextRequest } from "next/server";
import { GET as readDraft, PUT as saveDraft } from "@/app/api/drawing/route";
import { PATCH, POST } from "@/app/api/drawing/hold/route";
import { GET as readPublicPixels } from "@/app/api/pixels/route";
import { GET as readContent, PUT as writeContent } from "@/app/api/pixels/content/route";
import { mockDrawingEnabled } from "@/lib/drawing-backend";
import { HOLD_MINUTES } from "@/lib/drawing";
import type { DraftState, PixelEntry } from "@/lib/drawing";
import { DrawingError } from "@/lib/drawing-store";
import { createMockDrawingStore } from "@/lib/mock-drawing-store";
import { COLUMNS } from "@/lib/pixel-grid";

const pixels: PixelEntry[] = [[1, "#ff8b38"], [2, "#63c9f4"]];

function hasCode(code: string) {
  return (error: unknown) => error instanceof DrawingError && error.code === code;
}

test("the mock fixture exposes owned cells and rejects an overlapping drawing without a partial hold", () => {
  const store = createMockDrawingStore();
  const { pixels: fixture } = store.listConfirmedPixels(-1);
  assert.equal(fixture.length, 5);
  assert.equal(store.getDraft("painter").mock, true);

  assert.throws(() => store.holdDrawing("painter", [...pixels, fixture[0]], 0), hasCode("unavailable_pixels"));
  assert.equal(store.getDraft("painter").drawing, null);
  assert.equal(store.holdDrawing("other painter", pixels, 0).drawing?.state, "held");
});

test("mock drafts are scoped by owner and mock confirmation locks colors exactly once", () => {
  const store = createMockDrawingStore();
  const draft = store.saveDraft("painter", pixels, 0);
  assert.deepEqual(store.getDraft("painter"), draft);
  assert.deepEqual(store.getDraft("other painter").pixels, []);
  assert.throws(() => store.saveDraft("painter", [], 0), hasCode("stale_draft"));

  const held = store.holdDrawing("painter", pixels, draft.revision);
  assert(held.drawing);
  const { id } = held.drawing;
  assert.equal(held.drawing.amountCents, 200);
  assert.throws(() => store.saveDraft("painter", [], held.revision), hasCode("active_hold"));
  assert.throws(() => store.confirmMockDrawing("other painter", id), hasCode("hold_not_found"));
  assert.throws(() => store.holdDrawing("other painter", pixels, 0), hasCode("unavailable_pixels"));
  assert(!store.listConfirmedPixels(-1).pixels.some(([index]) => index === 1));

  const confirmed = store.confirmMockDrawing("painter", id);
  assert.equal(confirmed.drawing?.state, "confirmed");
  assert.deepEqual(confirmed.pixels, []);
  assert.deepEqual(store.confirmMockDrawing("painter", id), confirmed);
  assert.throws(() => store.releaseDrawing("painter", id), hasCode("confirmed"));
  assert.deepEqual(store.listConfirmedPixels(-1).pixels.slice(0, 2), pixels);
});

test("mock holds can be released or expire without disturbing a newer owner's hold", () => {
  let time = 1000;
  const store = createMockDrawingStore(() => time);

  const first = store.holdDrawing("first", pixels, 0);
  assert(first.drawing);
  time += HOLD_MINUTES * 60_000;
  assert.equal(store.getDraft("first").drawing?.state, "expired");
  const second = store.holdDrawing("second", pixels, 0);
  assert(second.drawing);
  assert.throws(() => store.confirmMockDrawing("first", first.drawing!.id), hasCode("inactive_hold"));
  store.releaseDrawing("first", first.drawing.id);
  assert.throws(() => store.holdDrawing("third", pixels, 0), hasCode("unavailable_pixels"));
  store.releaseDrawing("second", second.drawing.id);
  assert.equal(store.holdDrawing("third", pixels, 0).drawing?.state, "held");
});

function setMockEnvironment(t: TestContext, mode: "development" | "production") {
  const previousMode = process.env.NODE_ENV;
  const previousFlag = process.env.PIXEL_DRAWING_MOCK;
  t.after(() => {
    if (previousMode === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", previousMode);
    if (previousFlag === undefined) delete process.env.PIXEL_DRAWING_MOCK;
    else process.env.PIXEL_DRAWING_MOCK = previousFlag;
  });
  Reflect.set(process.env, "NODE_ENV", mode);
  process.env.PIXEL_DRAWING_MOCK = "1";
}

test("the mock painting routes persist edits and publish only confirmed pixels", async (t) => {
  setMockEnvironment(t, "development");
  const draftUrl = "http://localhost/api/drawing";
  const holdUrl = "http://localhost/api/drawing/hold";
  const publicRequest = new NextRequest("http://localhost/api/pixels");
  const initialPublic = await (await readPublicPixels(publicRequest)).json();

  const firstSession = await readDraft(new NextRequest(draftUrl));
  assert.equal(firstSession.status, 200);
  assert.deepEqual(await firstSession.json(), { enabled: true, mock: true, pixels: [], revision: 0, drawing: null });
  const owner = firstSession.cookies.get("pixel_globe_rush_mock_owner");
  assert(owner?.httpOnly);
  const headers = { cookie: `${owner.name}=${owner.value}`, "content-type": "application/json" };
  const paris = 134 * COLUMNS + 1658;
  const inland: PixelEntry[] = [[paris, "#ff8b38"], [paris + 1, "#63c9f4"]];

  const firstSave = await saveDraft(new NextRequest(draftUrl, {
    method: "PUT", headers, body: JSON.stringify({ pixels: [...inland].reverse(), revision: 0 })
  }));
  assert.equal(firstSave.status, 200);
  const saved: DraftState = await firstSave.json();
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.pixels, inland);

  const coastal = 388 * COLUMNS + 1478;
  const editedPixels: PixelEntry[] = [[paris, "#ab8cff"], [coastal, "#63c9f4"]];
  const edit = await saveDraft(new NextRequest(draftUrl, {
    method: "PUT", headers, body: JSON.stringify({ pixels: editedPixels, revision: saved.revision })
  }));
  assert.equal(edit.status, 200);
  const edited: DraftState = await edit.json();
  assert.equal(edited.revision, 2);
  assert.deepEqual(edited.pixels, editedPixels);

  const staleWrite = await saveDraft(new NextRequest(draftUrl, {
    method: "PUT", headers, body: JSON.stringify({ pixels: [], revision: saved.revision })
  }));
  assert.equal(staleWrite.status, 409);
  assert.equal((await staleWrite.json()).code, "stale_draft");

  const reloaded = await readDraft(new NextRequest(draftUrl, { headers }));
  assert.equal(reloaded.status, 200);
  assert.deepEqual(await reloaded.json(), edited);
  const otherSession = await readDraft(new NextRequest(draftUrl));
  assert.deepEqual((await otherSession.json()).pixels, []);

  const openOcean: PixelEntry = [522 * COLUMNS + 273, "#ff8b38"];
  const rejected = await POST(new NextRequest(holdUrl, {
    method: "POST", headers, body: JSON.stringify({ pixels: [...edited.pixels, openOcean], revision: edited.revision })
  }));
  assert.equal(rejected.status, 409);
  assert.deepEqual(await rejected.json(), {
    code: "ineligible_pixels",
    conflicts: [openOcean[0]],
    error: "Remove open-water pixels from your draft before continuing."
  });
  assert.deepEqual(await (await readDraft(new NextRequest(draftUrl, { headers }))).json(), edited);

  const reservation = await POST(new NextRequest(holdUrl, {
    method: "POST", headers, body: JSON.stringify({ pixels: edited.pixels, revision: edited.revision })
  }));
  assert.equal(reservation.status, 200);
  const reserved: DraftState = await reservation.json();
  assert.equal(reserved.drawing?.state, "held");
  assert.equal(reserved.drawing.count, 2);
  assert.equal(reserved.drawing.amountCents, 200);
  assert.deepEqual(await (await readPublicPixels(publicRequest)).json(), initialPublic);

  const confirmation = await PATCH(new NextRequest(holdUrl, {
    method: "PATCH", headers, body: JSON.stringify({ id: reserved.drawing.id })
  }));
  assert.equal(confirmation.status, 200);
  const confirmed: DraftState = await confirmation.json();
  assert.equal(confirmed.drawing?.state, "confirmed");
  assert.deepEqual(confirmed.pixels, []);
  const publicPixels: PixelEntry[] = [...initialPublic.pixels, ...editedPixels];
  publicPixels.sort(([a], [b]) => a - b);
  assert.deepEqual((await (await readPublicPixels(publicRequest)).json()).pixels, publicPixels);
});

test("the mock checkout stays disabled in production even with the mock flag", async (t) => {
  setMockEnvironment(t, "production");

  assert.equal(mockDrawingEnabled(), false);
  const checkout = await POST(new NextRequest("http://localhost/api/drawing/hold", {
    method: "POST", body: JSON.stringify({ pixels, revision: 0 })
  }));
  assert.equal(checkout.status, 503);
  assert.equal((await checkout.json()).code, "checkout_unavailable");
  const response = await PATCH(new NextRequest("http://localhost/api/drawing/hold", {
    method: "PATCH", body: JSON.stringify({ id: "00000000-0000-0000-0000-000000000000" })
  }));
  assert.equal(response.status, 404);
});

test("the pixel-content routes keep public data read-only and reject mixed-owner edits in full", async (t) => {
  setMockEnvironment(t, "development");
  const draftUrl = "http://localhost/api/drawing";
  const holdUrl = draftUrl + "/hold";
  const contentUrl = "http://localhost/api/pixels/content";
  const index = 134 * COLUMNS + 1666;
  const foreignIndex = 387 * COLUMNS + 1483;
  const read = (pixel = index, cookie?: string) => readContent(new NextRequest(`${contentUrl}?index=${pixel}`, {
    headers: cookie ? { cookie } : undefined
  }));
  const session = (await readDraft(new NextRequest(draftUrl))).cookies.get("pixel_globe_rush_mock_owner");
  assert(session);
  const cookie = `${session.name}=${session.value}`;
  const headers = { cookie, "content-type": "application/json" };
  const write = (input: unknown, requestHeaders: Record<string, string> = headers) => writeContent(new NextRequest(contentUrl, {
    method: "PUT", headers: requestHeaders, body: JSON.stringify(input)
  }));

  const invalidIndex = await readContent(new NextRequest(contentUrl + "?index=-1"));
  assert.equal(invalidIndex.status, 400);
  const reserved = await POST(new NextRequest(holdUrl, {
    method: "POST", headers, body: JSON.stringify({ pixels: [[index, "#ff8b38"]], revision: 0 })
  }));
  assert.equal(reserved.status, 200);
  const draft: DraftState = await reserved.json();
  assert(draft.drawing);
  assert.deepEqual(await (await read()).json(), { selection: null });
  assert.equal((await PATCH(new NextRequest(holdUrl, {
    method: "PATCH", headers, body: JSON.stringify({ id: draft.drawing.id })
  }))).status, 200);

  const input = { indices: [index], statement: "A public statement", websiteUrl: "https://example.com" };
  assert.equal((await write(input, { "content-type": "application/json" })).status, 401);
  assert.equal((await write({ ...input, websiteUrl: "javascript:alert(1)" })).status, 400);
  assert.equal((await write(input)).status, 200);

  const foreignBefore = await (await read(foreignIndex)).json();
  const mixed = await write({ ...input, indices: [index, foreignIndex], statement: "Attempted overwrite" });
  assert.equal(mixed.status, 403);
  assert.deepEqual(await (await read(foreignIndex)).json(), foreignBefore);

  const publicReply = await read();
  assert.equal(publicReply.headers.get("cache-control"), "no-store");
  const { selection } = await publicReply.json();
  assert.notEqual(selection.ownerPublicId, session.value);
  assert.deepEqual(selection, {
    ownerPublicId: selection.ownerPublicId,
    content: { statement: input.statement, websiteUrl: "https://example.com/" },
    canEdit: false,
    matching: [index],
    other: []
  });
  assert.deepEqual((await (await read(index, cookie)).json()).selection, { ...selection, canEdit: true });
});
