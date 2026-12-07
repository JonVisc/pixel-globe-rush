import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { cellFromIndex, COLUMNS, ROWS } from "@/lib/pixel-grid";
import { MAX_FRAMED_GLOBE_ANGLE, framePixelArea, pixelAreaGlobeAltitude } from "@/lib/pixel-area";
import { purchaseIdFromShareCode, purchaseShareCode } from "@/lib/purchase-share";

test("purchase links carry the full ID in a canonical 22-character URL code", () => {
  for (const id of [randomUUID(), "ffffffff-ffff-ffff-ffff-ffffffffffff", "00000000-0000-0000-0000-000000000000"]) {
    const code = purchaseShareCode(id);
    assert.match(code, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(purchaseIdFromShareCode(code), id);
    assert.equal(purchaseIdFromShareCode(code + "="), null);
    assert.equal(purchaseIdFromShareCode(code.slice(0, -1) + "B"), null);
    assert.equal(purchaseIdFromShareCode(code.replace(/^./, "+")), null);
  }
});

test("a one-pixel purchase centers on that pixel and zooms in", () => {
  const col = 1050;
  const row = 550;
  const cell = cellFromIndex(col, row);
  const { globe, map } = framePixelArea([row * COLUMNS + col]);
  assert(Math.abs(globe.lat - cell.lat) < 1e-9);
  assert(Math.abs(globe.lng - cell.lon) < 1e-9);
  assert(Math.abs(map.x - (col + 0.5) / COLUMNS) < 1e-9);
  assert(Math.abs(map.y - (row + 0.5) / ROWS) < 1e-9);
  assert(pixelAreaGlobeAltitude(globe, 1.6, 2) < 0.06);
});

test("disconnected groups use the short arc across the antimeridian", () => {
  const row = 665;
  const { globe, map } = framePixelArea([row * COLUMNS + 3, (row + 10) * COLUMNS + COLUMNS - 4]);
  assert(Math.abs(Math.abs(globe.lng) - 180) < 0.2);
  assert(Math.min(map.x, 1 - map.x) < 1e-9);
  assert.equal(map.width, 8 / COLUMNS);
  assert(Math.abs(map.height - 11 / ROWS) < 1e-9);
  const portrait = pixelAreaGlobeAltitude(globe, 0.4, 4);
  assert(portrait > pixelAreaGlobeAltitude(globe, 1.6, 2));
});

test("purchases spanning opposite sides of Earth have a finite globe overview and a map frame", () => {
  const { globe, map } = framePixelArea([Math.floor(ROWS / 2) * COLUMNS,
    Math.floor(ROWS / 2) * COLUMNS + Math.floor(COLUMNS / 2)]);
  assert(globe.angle > MAX_FRAMED_GLOBE_ANGLE);
  assert.equal(pixelAreaGlobeAltitude(globe, 1.6, 2), 2);
  assert(map.width > 0.49 && map.width < 0.51);
});
