import assert from "node:assert/strict";
import { test } from "node:test";
import { idleGlobeOrbit, TOUR_SECONDS } from "@/lib/globe-tour";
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

test("the tour crosses the date line smoothly and loops at the Atlantic logo", () => {
  const orbit = idleGlobeOrbit({ lat: 28, lng: -43 });
  let previous = orbit(0);
  let crossed = false;
  for (let i = 1; i <= TOUR_SECONDS * 10; i++) {
    const point = orbit(i / 10);
    const delta = point.lng - previous.lng;
    if (delta > 350) crossed = true;
    assert.ok(Math.abs((delta + 540) % 360 - 180) < 5);
    assert.ok(Math.abs(point.lat - previous.lat) < 2);
    previous = point;
  }
  assert.ok(crossed);
  assert.deepEqual(previous, orbit(0));
  assert.ok(Math.abs(previous.lat - 28) < 1e-6 && Math.abs(previous.lng + 43) < 1e-6);
});

test("resuming from a manual view starts without a jump", () => {
  const orbit = idleGlobeOrbit({ lat: 70, lng: -80 });
  assert.ok(Math.abs(orbit(0).lat - 70) < 1e-6);
  assert.ok(Math.abs(orbit(0).lng + 80) < 1e-6);
});

test("the tour holds the logo for three seconds each lap and visits Antarctica and southern Africa", () => {
  const orbit = idleGlobeOrbit({ lat: 28, lng: -43 });
  for (const start of [0, TOUR_SECONDS]) {
    assert.deepEqual(orbit(start + 3), orbit(0));
    assert.notDeepEqual(orbit(start + 3.1), orbit(0));
  }
  const points = Array.from({ length: TOUR_SECONDS * 10 }, (_, i) => orbit(i / 10));
  assert.ok(points.some(({ lat, lng }) => lat < -68 && lng < -60));
  assert.ok(points.some(({ lat, lng }) => lat < -20 && lng > 15 && lng < 28));
  assert.ok(points.every(({ lat, lng }) => Math.abs(lng) < 165 || lat < 58));
});
