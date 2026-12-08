import { COLUMNS, ROWS } from "@/lib/pixel-grid";

export const PIXEL_EDGE = { west: 1, east: 2, north: 4, south: 8 } as const;
export type PixelOutline = ReadonlyMap<number, number>;

export function outlinePixels(indices: number[]): PixelOutline {
  const area = new Set(indices);
  const outline = new Map<number, number>();
  for (const index of area) {
    const col = index % COLUMNS;
    const west = col === 0 ? index + COLUMNS - 1 : index - 1;
    const east = col === COLUMNS - 1 ? index - COLUMNS + 1 : index + 1;
    let edges = 0;
    if (!area.has(west)) edges |= PIXEL_EDGE.west;
    if (!area.has(east)) edges |= PIXEL_EDGE.east;
    if (index < COLUMNS || !area.has(index - COLUMNS)) edges |= PIXEL_EDGE.north;
    if (index >= (ROWS - 1) * COLUMNS || !area.has(index + COLUMNS)) edges |= PIXEL_EDGE.south;
    if (edges) outline.set(index, edges);
  }
  return outline;
}
