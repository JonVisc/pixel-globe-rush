import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { PATCH } from "@/app/api/drawing/hold/route";
import { mockDrawingEnabled } from "@/lib/drawing-backend";
import { HOLD_MINUTES } from "@/lib/drawing";
import type { PixelEntry } from "@/lib/drawing";
import { DrawingError } from "@/lib/drawing-store";
import { createMockDrawingStore } from "@/lib/mock-drawing-store";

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

test("the mock confirmation endpoint stays disabled in production even with the mock flag", async (t) => {
  const previousMode = process.env.NODE_ENV;
  const previousFlag = process.env.PIXEL_DRAWING_MOCK;
  t.after(() => {
    if (previousMode === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", previousMode);
    if (previousFlag === undefined) delete process.env.PIXEL_DRAWING_MOCK;
    else process.env.PIXEL_DRAWING_MOCK = previousFlag;
  });
  Reflect.set(process.env, "NODE_ENV", "production");
  process.env.PIXEL_DRAWING_MOCK = "1";

  assert.equal(mockDrawingEnabled(), false);
  const response = await PATCH(new NextRequest("http://localhost/api/drawing/hold", {
    method: "PATCH", body: JSON.stringify({ id: "00000000-0000-0000-0000-000000000000" })
  }));
  assert.equal(response.status, 404);
});
