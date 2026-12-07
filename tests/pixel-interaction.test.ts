import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraProgress } from "@/lib/camera-transition";
import { isPixelDrag, pointerTravel } from "@/lib/pixel-gesture";

test("a stationary click and movement up to 14 CSS pixels can select a cell", () => {
  assert.equal(isPixelDrag(pointerTravel(0, 0, 0)), false);
  assert.equal(isPixelDrag(pointerTravel(0, 14, 0)), false);
  assert.equal(isPixelDrag(pointerTravel(0, 9, 10)), false);
  assert.equal(isPixelDrag(pointerTravel(0, 15, 0)), true);
  assert.equal(isPixelDrag(pointerTravel(0, 11, 11)), true);
});

test("a drag remains a drag if the pointer returns to the press position", () => {
  const movement = pointerTravel(0, -16, 0);
  assert.equal(pointerTravel(movement, 0, 0), 16);
  assert.equal(isPixelDrag(pointerTravel(movement, 0, 0)), true);
});

test("camera movement eases in and out and stops at the offset center", () => {
  const elapsed = [0, 105, 210, 315, 420];
  assert.deepEqual(elapsed.map(cameraProgress), [0, 0.0625, 0.5, 0.9375, 1]);
  assert.equal(cameraProgress(-1), 0);
  assert.equal(cameraProgress(600), 1);
});
