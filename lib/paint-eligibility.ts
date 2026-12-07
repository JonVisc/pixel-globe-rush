import { polygons } from "@/lib/land";
import type { Land } from "@/lib/land";
import { COLUMNS, project, ROWS } from "@/lib/pixel-grid";

// Allow for rounding when a geographic coordinate falls exactly on a grid boundary.
const CELL_EPSILON = 1e-9;

function latitudeAtRow(row: number) {
  return Math.asin(1 - 2 * row / ROWS) * 180 / Math.PI;
}

function columnAtLongitude(longitude: number) {
  // Keep +180 at the right edge. The source geometry is cut at the antimeridian.
  return (longitude + 180) / 360 * COLUMNS;
}

function markBoundary(cells: Uint8Array, row: number, minColumn: number, maxColumn: number) {
  const first = Math.floor(minColumn - CELL_EPSILON);
  const last = Math.floor(maxColumn + CELL_EPSILON);
  const offset = row * COLUMNS;
  cells.fill(1, offset + Math.max(0, first), offset + Math.min(COLUMNS, last + 1));
  if (first < 0) cells[offset + COLUMNS - 1] = 1;
  if (last >= COLUMNS) cells[offset] = 1;
}

export function createLandCoverage(land: Land) {
  const landCells = new Uint8Array(COLUMNS * ROWS);
  const rowEdges = Array.from({ length: ROWS + 1 }, (_, row) => latitudeAtRow(row));
  const rowCenters = Array.from({ length: ROWS }, (_, row) => latitudeAtRow(row + 0.5));

  for (const polygon of polygons(land)) {
    const crossings: number[][] = Array.from({ length: ROWS }, () => []);
    for (const ring of polygon) {
      for (let i = 0; i < ring.length; i++) {
        const [startLon, startLat] = ring[i];
        const [endLon, endLat] = ring[(i + 1) % ring.length];
        const north = Math.max(startLat, endLat);
        const south = Math.min(startLat, endLat);
        const firstRow = Math.max(0, Math.floor(project(north, 0).y * ROWS - CELL_EPSILON));
        const lastRow = Math.min(ROWS - 1, Math.floor(project(south, 0).y * ROWS + CELL_EPSILON));
        const startColumn = columnAtLongitude(startLon);
        const endColumn = columnAtLongitude(endLon);

        if (north === south) {
          for (let row = firstRow; row <= lastRow; row++) {
            markBoundary(landCells, row, Math.min(startColumn, endColumn), Math.max(startColumn, endColumn));
          }
          continue;
        }

        function columnAtLatitude(latitude: number) {
          return startColumn + (endColumn - startColumn) * (latitude - startLat) / (endLat - startLat);
        }

        for (let row = firstRow; row <= lastRow; row++) {
          const a = columnAtLatitude(Math.min(north, rowEdges[row]));
          const b = columnAtLatitude(Math.max(south, rowEdges[row + 1]));
          markBoundary(landCells, row, Math.min(a, b), Math.max(a, b));

          const center = rowCenters[row];
          if (south <= center && center < north) crossings[row].push(columnAtLatitude(center));
        }
      }
    }

    // Boundaries catch slivers and corner touches. An even-odd scan fills the
    // remaining interiors while preserving holes in each polygon.
    for (let row = 0; row < ROWS; row++) {
      const columns = crossings[row].sort((a, b) => a - b);
      const offset = row * COLUMNS;
      for (let i = 0; i + 1 < columns.length; i += 2) {
        const first = Math.ceil(columns[i] - 0.5);
        const last = Math.floor(columns[i + 1] - 0.5);
        landCells.fill(1, offset + first, offset + last + 1);
      }
    }
  }

  return landCells;
}

export function createPaintEligibility(land: Land) {
  const landCells = createLandCoverage(land);
  const eligible = new Uint8Array(landCells.length);
  for (let row = 0; row < ROWS; row++) {
    const offset = row * COLUMNS;
    for (let column = 0; column < COLUMNS; column++) {
      if (!landCells[offset + column]) continue;
      const west = column === 0 ? COLUMNS - 1 : column - 1;
      const east = column === COLUMNS - 1 ? 0 : column + 1;
      for (let neighbor = Math.max(0, row - 1); neighbor <= Math.min(ROWS - 1, row + 1); neighbor++) {
        const start = neighbor * COLUMNS;
        eligible[start + west] = eligible[start + column] = eligible[start + east] = 1;
      }
    }
  }
  return eligible;
}
