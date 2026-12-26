import assert from "node:assert/strict";
import { test } from "node:test";
import { cellFromIndex, COLUMNS, ROWS } from "@/lib/pixel-grid";
import { parseDrawingPixels } from "@/lib/drawing";
import { formatPixelCount, formatPixelPrice, paintStroke, readPaintDraft, waterPaintColor } from "@/lib/pixel-paint";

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

test("local recovery skips invalid pixels while API drafts reject the entire input", () => {
  const valid = [0, "#aBC123"];
  for (const invalid of [[1, "abcdef"], [1, "#xyz123"], [1, null], [COLUMNS * ROWS, "#ffffff"]]) {
    const entries = [valid, invalid];
    assert.deepEqual([...readPaintDraft(JSON.stringify(entries))], [[0, "#abc123"]]);
    assert.equal(parseDrawingPixels(entries), null);
  }
  assert.deepEqual(parseDrawingPixels([valid]), [[0, "#abc123"]]);
});

test("pixel counts use singular labels and thousands separators", () => {
  assert.equal(formatPixelCount(0), "0 pixels");
  assert.equal(formatPixelCount(1), "1 pixel");
  assert.equal(formatPixelCount(1250), "1,250 pixels");
});
