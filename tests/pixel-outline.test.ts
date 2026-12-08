import assert from "node:assert/strict";
import { test } from "node:test";
import { COLUMNS } from "@/lib/pixel-grid";
import { outlinePixels, PIXEL_EDGE } from "@/lib/pixel-outline";

test("each disconnected part gets a perimeter without shared or interior edges", () => {
  const { west, east, north, south } = PIXEL_EDGE;
  const upperLeft = 5 * COLUMNS + 10;
  const island = upperLeft + 10;
  const block = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => upperLeft + row * COLUMNS + column));
  const outline = outlinePixels([...block, island]);

  assert.equal(outline.size, 9);
  assert.equal(outline.has(upperLeft + COLUMNS + 1), false);
  assert.equal(outline.get(upperLeft), west | north);
  assert.equal(outline.get(upperLeft + 1), north);
  assert.equal(outline.get(upperLeft + 2 * COLUMNS + 2), east | south);
  assert.equal(outline.get(island), west | east | north | south);
});

test("cells that meet across the antimeridian share an edge", () => {
  const { west, east, north, south } = PIXEL_EDGE;
  const first = 4 * COLUMNS;
  const last = first + COLUMNS - 1;
  const outline = outlinePixels([first, last]);
  assert.equal(outline.get(first), east | north | south);
  assert.equal(outline.get(last), west | north | south);
});
