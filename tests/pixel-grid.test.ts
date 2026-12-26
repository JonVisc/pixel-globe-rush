import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CELL_AREA_KM2, CELL_COUNT, COLUMNS, LAND_EQUIVALENT_CELLS, ROWS, cellFromIndex,
  cellFromPixelIndex, coordinateToCell, isPixelIndex, pixelIndex, project, projectedToCell
} from "@/lib/pixel-grid";

test("the globe and map share cell IDs at each cell center", () => {
  for (const [col, row] of [[0, 0], [577, 244], [1597, 370], [1640, 522], [COLUMNS - 1, ROWS - 1]]) {
    const cell = cellFromIndex(col, row);
    const { x, y } = project(cell.lat, cell.lon);

    assert.equal(cell.id, `${col}:${row}`);
    assert.deepEqual(projectedToCell(x, y), cell);
    assert.deepEqual(coordinateToCell(cell.lat, cell.lon), cell);
    assert(Math.abs(x - (col + 0.5) / COLUMNS) < 1e-12);
    assert(Math.abs(y - (row + 0.5) / ROWS) < 1e-12);
  }
});

test("longitude wraps at the antimeridian and rows clamp at the poles", () => {
  assert.deepEqual(coordinateToCell(0, 180), coordinateToCell(0, -180));
  assert.deepEqual(projectedToCell(-0.001, 0.5), projectedToCell(0.999, 0.5));
  assert.equal(cellFromIndex(-1, -1).id, `${COLUMNS - 1}:0`);
  assert.equal(cellFromIndex(COLUMNS, ROWS).id, `0:${ROWS - 1}`);
  assert.equal(coordinateToCell(90, 0).row, 0);
  assert.equal(coordinateToCell(-90, 0).row, ROWS - 1);
});

test("a step across a cell boundary changes only the corresponding grid index", () => {
  const col = 577;
  const row = 244;
  const x = (col + 1) / COLUMNS;
  const y = (row + 1) / ROWS;

  assert.equal(projectedToCell(x - 1e-8, y - 1e-8).id, "577:244");
  assert.equal(projectedToCell(x + 1e-8, y - 1e-8).id, "578:244");
  assert.equal(projectedToCell(x - 1e-8, y + 1e-8).id, "577:245");
});

test("cell area and the land-equivalent estimate match the documented grid", () => {
  assert.equal(COLUMNS, 3281);
  assert.equal(ROWS, 1044);
  assert(Math.abs(CELL_AREA_KM2 - 148.9) < 0.05);
  assert(Math.abs(LAND_EQUIVALENT_CELLS - 1_000_000) < 1000);
});

test("flat pixel indices round-trip at row and grid boundaries", () => {
  for (const index of [0, COLUMNS - 1, COLUMNS, CELL_COUNT - 1]) {
    assert.ok(isPixelIndex(index));
    const cell = cellFromPixelIndex(index);
    assert.equal(cell.id, `${index % COLUMNS}:${Math.floor(index / COLUMNS)}`);
    assert.equal(pixelIndex(cell), index);
  }
  for (const invalid of [-1, 0.5, CELL_COUNT, "0", NaN, null]) {
    assert.equal(isPixelIndex(invalid), false);
  }
});
