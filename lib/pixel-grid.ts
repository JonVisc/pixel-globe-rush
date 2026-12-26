import { clamp, clampUnit } from "@/lib/math";

export const EARTH_RADIUS_KM = 6371.0088;
export const TARGET_CELL_KM = 12.2;
export const WORLD_WIDTH_KM = 2 * Math.PI * EARTH_RADIUS_KM;
export const WORLD_HEIGHT_KM = 2 * EARTH_RADIUS_KM;
export const COLUMNS = Math.round(WORLD_WIDTH_KM / TARGET_CELL_KM);
export const ROWS = Math.round(WORLD_HEIGHT_KM / TARGET_CELL_KM);
export const CELL_COUNT = COLUMNS * ROWS;
export const CELL_AREA_KM2 = WORLD_WIDTH_KM * WORLD_HEIGHT_KM / CELL_COUNT;
export const LAND_EQUIVALENT_CELLS = Math.round(149_000_000 / CELL_AREA_KM2);

export type PixelCell = {
  id: string;
  col: number;
  row: number;
  lat: number;
  lon: number;
};

export function isPixelIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < CELL_COUNT;
}

export function pixelIndex({ col, row }: Pick<PixelCell, "col" | "row">) {
  return row * COLUMNS + col;
}

export function cellFromPixelIndex(index: number) {
  return cellFromIndex(index % COLUMNS, Math.floor(index / COLUMNS));
}

export function wrapUnit(value: number) {
  return ((value % 1) + 1) % 1;
}

export function project(lat: number, lon: number) {
  return {
    x: wrapUnit((lon + 180) / 360),
    y: (1 - Math.sin(clamp(lat, -90, 90) * Math.PI / 180)) / 2
  };
}

// Integer grid positions are edges. Add half a cell to sample the center.
export function latitudeAtRow(row: number) {
  return Math.asin(1 - 2 * row / ROWS) * 180 / Math.PI;
}

export function columnAtLongitude(longitude: number) {
  // Keep +180 at the right edge. The source geometry is cut at the antimeridian.
  return (longitude + 180) / 360 * COLUMNS;
}

export function longitudeAtColumn(col: number) {
  return 360 * col / COLUMNS - 180;
}

export function cellFromIndex(col: number, row: number): PixelCell {
  col = ((col % COLUMNS) + COLUMNS) % COLUMNS;
  row = clamp(row, 0, ROWS - 1);
  return {
    id: `${col}:${row}`,
    col,
    row,
    lat: latitudeAtRow(row + 0.5),
    lon: longitudeAtColumn(col + 0.5)
  };
}

export function projectedToCell(x: number, y: number) {
  return cellFromIndex(Math.floor(wrapUnit(x) * COLUMNS), Math.floor(clampUnit(y) * ROWS));
}

export function coordinateToCell(lat: number, lon: number) {
  const { x, y } = project(lat, lon);
  return projectedToCell(x, y);
}
