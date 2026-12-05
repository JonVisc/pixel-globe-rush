export const EARTH_RADIUS_KM = 6371.0088;
export const TARGET_CELL_KM = 12.2;
export const WORLD_WIDTH_KM = 2 * Math.PI * EARTH_RADIUS_KM;
export const WORLD_HEIGHT_KM = 2 * EARTH_RADIUS_KM;
export const COLUMNS = Math.round(WORLD_WIDTH_KM / TARGET_CELL_KM);
export const ROWS = Math.round(WORLD_HEIGHT_KM / TARGET_CELL_KM);
export const CELL_AREA_KM2 = WORLD_WIDTH_KM * WORLD_HEIGHT_KM / (COLUMNS * ROWS);
export const LAND_EQUIVALENT_CELLS = Math.round(149_000_000 / CELL_AREA_KM2);

export type PixelCell = {
  id: string;
  col: number;
  row: number;
  lat: number;
  lon: number;
};

export function wrapUnit(value: number) {
  return ((value % 1) + 1) % 1;
}

function clampUnit(value: number) {
  return Math.min(1, Math.max(0, value));
}

export function project(lat: number, lon: number) {
  return {
    x: wrapUnit((lon + 180) / 360),
    y: (1 - Math.sin(Math.min(90, Math.max(-90, lat)) * Math.PI / 180)) / 2
  };
}

export function cellFromIndex(col: number, row: number): PixelCell {
  col = ((col % COLUMNS) + COLUMNS) % COLUMNS;
  row = Math.max(0, Math.min(ROWS - 1, row));
  return {
    id: `${col}:${row}`,
    col,
    row,
    lat: Math.asin(1 - 2 * (row + 0.5) / ROWS) * 180 / Math.PI,
    lon: 360 * (col + 0.5) / COLUMNS - 180
  };
}

export function projectedToCell(x: number, y: number) {
  return cellFromIndex(Math.floor(wrapUnit(x) * COLUMNS), Math.floor(clampUnit(y) * ROWS));
}

export function coordinateToCell(lat: number, lon: number) {
  const { x, y } = project(lat, lon);
  return projectedToCell(x, y);
}
