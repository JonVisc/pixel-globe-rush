import assert from "node:assert/strict";
import { test } from "node:test";
import { cellFromIndex, COLUMNS, ROWS } from "@/lib/pixel-grid";
import { formatPixelPrice, paintStroke, readPaintDraft, waterPaintColor } from "@/lib/pixel-paint";

test("brush strokes fill intervening pixels and take the short route across the antimeridian", () => {
  const row = 10;
  const from = cellFromIndex(COLUMNS - 2, row);
  const to = cellFromIndex(1, row);

  assert.deepEqual([...paintStroke(from, to, 1)], [
    row * COLUMNS + COLUMNS - 2,
    row * COLUMNS + COLUMNS - 1,
    row * COLUMNS,
    row * COLUMNS + 1
  ]);
});

test("a square brush covers unique cells and clips at a pole", () => {
  const inland = cellFromIndex(100, 100);
  assert.equal(paintStroke(inland, inland, 3).size, 9);
  assert.equal(paintStroke(inland, inland, 5).size, 25);

  const pole = cellFromIndex(0, 0);
  assert.deepEqual([...paintStroke(pole, pole, 3)], [COLUMNS - 1, 0, 1, 2 * COLUMNS - 1, COLUMNS, COLUMNS + 1]);
});

test("paint drafts accept only valid colors and cell indexes", () => {
  const draft = readPaintDraft(JSON.stringify([
    [0, "#FF8B38"], [1, "#12"], [2.5, "#000000"], [-1, "#000000"],
    [ROWS * COLUMNS, "#000000"], [ROWS * COLUMNS - 1, "#45aabb"], "bad entry"
  ]));
  assert.deepEqual([...draft], [[0, "#ff8b38"], [ROWS * COLUMNS - 1, "#45aabb"]]);
  assert.equal(readPaintDraft("{not json").size, 0);
});

test("water paint blends the color evenly and drawing estimates count each pixel once", () => {
  assert.equal(waterPaintColor("#ff8b38"), "rgb(142.5 125.5 114.5)");
  const draft = readPaintDraft(JSON.stringify([[0, "#ff8b38"], [0, "#63c9f4"], [1, "#ff8b38"]]));
  assert.equal(formatPixelPrice(draft.size), "$2.00");
});
