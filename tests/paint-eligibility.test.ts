import assert from "node:assert/strict";
import { test } from "node:test";
import type { Land } from "@/lib/land";
import { createPaintEligibility } from "@/lib/paint-eligibility";
import { coordinateToCell, COLUMNS, ROWS } from "@/lib/pixel-grid";
import { loadServerPaintEligibility } from "@/lib/server-paint-eligibility";
import { atlanticWordmark } from "@/lib/atlantic-wordmark";
import { placeArtwork, visibleDemoSites } from "@/lib/simulation/locations";

function point(column: number, row: number): [number, number] {
  return [column / COLUMNS * 360 - 180, Math.asin(1 - 2 * row / ROWS) * 180 / Math.PI];
}

function rectangle(left: number, top: number, right: number, bottom: number) {
  return [point(left, top), point(right, top), point(right, bottom), point(left, bottom), point(left, top)];
}

function maskFor(...rings: ReturnType<typeof rectangle>[]) {
  const land: Land = { features: [{ geometry: { type: "Polygon", coordinates: rings } }] };
  return createPaintEligibility(land);
}

test("a tiny sliver qualifies its cell and all eight neighbors, stopping after one ring", () => {
  const mask = maskFor(rectangle(100.001, 100.001, 100.003, 100.003));
  const actual: number[] = [];
  mask.forEach((value, index) => { if (value) actual.push(index); });
  const expected = [99, 100, 101].flatMap((row) => [99, 100, 101].map((col) => row * COLUMNS + col));
  assert.deepEqual(actual, expected);
});

test("a land corner exactly on a grid intersection qualifies every cell that touches it", () => {
  const mask = maskFor([
    point(100, 100), point(100.1, 100.2), point(100.2, 100.1), point(100, 100)
  ]);
  assert.equal(mask[98 * COLUMNS + 98], 1);
  assert.equal(mask[98 * COLUMNS + 97], 0);
});

test("eligible neighbors wrap at the antimeridian without wrapping across the poles", () => {
  const sliver = maskFor(rectangle(COLUMNS - 0.2, 0.1, COLUMNS - 0.1, 0.2));
  assert.equal(sliver[COLUMNS], 1);
  assert.equal(sliver[COLUMNS + 1], 0);
  assert.equal(sliver[(ROWS - 1) * COLUMNS], 0);

  const reachesSeam = maskFor(rectangle(COLUMNS - 0.2, 10.1, COLUMNS, 10.2));
  assert.equal(reachesSeam[11 * COLUMNS + 1], 1);
  assert.equal(reachesSeam[11 * COLUMNS + 2], 0);
});

test("land interiors qualify while large holes retain ineligible water", () => {
  const mask = maskFor(rectangle(90.2, 90.2, 110.8, 110.8), rectangle(95.2, 95.2, 105.8, 105.8));
  assert.equal(mask[93 * COLUMNS + 93], 1);
  assert.equal(mask[100 * COLUMNS + 96], 1);
  assert.equal(mask[100 * COLUMNS + 100], 0);
});

test("the bundled coastlines distinguish inland, adjacent water, and open ocean", async () => {
  const mask = await loadServerPaintEligibility();
  const inland = coordinateToCell(48, 2);
  const ocean = coordinateToCell(0, -150);
  assert.equal(mask[inland.row * COLUMNS + inland.col], 1);
  assert.equal(mask[388 * COLUMNS + 1478], 1);
  assert.equal(mask[ocean.row * COLUMNS + ocean.col], 0);
});

test("the Atlantic wordmark occupies only water outside the purchasable grid", async () => {
  const eligible = await loadServerPaintEligibility();
  assert.ok(atlanticWordmark.size > 0);
  for (const index of atlanticWordmark.keys()) assert.equal(eligible[index], 0, `Wordmark pixel ${index}`);
});

test("all demo canvases fit on purchasable cells without overlapping", async () => {
  const eligible = await loadServerPaintEligibility();
  const sites = placeArtwork(eligible);
  assert.equal(sites.length, 96);
  const visible = visibleDemoSites(sites).map(([, site]) => site);
  assert.equal(visible.length, 32);
  const trials = visible.filter((site) => site.trial);
  assert.ok(trials.length > visible.length / 2);
  assert.ok(trials.some((site) => site.trial === "你好"));
  assert.ok(trials.every((site) => site.format !== "illustration"));
  assert.equal(visible.filter((site) => site.format === "miniature").length, 12);
  assert.deepEqual(new Set(visible.map((site) => site.format)), new Set(sites.map((site) => site.format)));
  assert.deepEqual(new Set(sites.map(({ format }) => format)), new Set(["sign", "patch", "note", "sketch", "illustration", "miniature"]));
  assert.ok(sites.filter(({ format }) => format === "illustration").length < sites.length / 3);
  const occupied = new Uint8Array(eligible.length);
  for (const { left, top, width, height } of sites) {
    for (let y = top; y < top + height; y++) {
      for (let x = left; x < left + width; x++) {
        const index = y * COLUMNS + x;
        assert.equal(eligible[index], 1);
        assert.equal(occupied[index], 0);
        occupied[index] = 1;
      }
    }
  }
});
