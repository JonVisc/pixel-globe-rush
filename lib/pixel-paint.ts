import { COLUMNS, isPixelIndex, ROWS } from "@/lib/pixel-grid";
import type { PixelCell } from "@/lib/pixel-grid";

export const WATER_TINT = [30, 112, 173] as const;
export const PIXEL_PRICE_CENTS = 100;

export type BrushSize = 1 | 3 | 5;
export type PaintedPixels = ReadonlyMap<number, string>;
export type PaintInput = {
  begin: (cell: PixelCell) => void;
  move: (cell: PixelCell | null) => void;
  end: () => void;
};

export function isPixelColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

export function pixelRgb(color: string) {
  const hex = Number.parseInt(color.slice(1), 16);
  return [hex >> 16 & 255, hex >> 8 & 255, hex & 255] as const;
}

export function waterPaintColor(color: string) {
  const rgb = pixelRgb(color).map((channel, index) => (channel + WATER_TINT[index]) / 2);
  return `rgb(${rgb.join(" ")})`;
}

export function paintStroke(from: PixelCell, to: PixelCell, size: BrushSize) {
  let dx = to.col - from.col;
  if (dx > COLUMNS / 2) dx -= COLUMNS;
  if (dx < -COLUMNS / 2) dx += COLUMNS;
  const dy = to.row - from.row;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  const radius = (size - 1) / 2;
  const pixels = new Set<number>();

  for (let step = 0; step <= steps; step++) {
    const column = from.col + Math.round(dx * step / steps);
    const row = from.row + Math.round(dy * step / steps);
    for (let y = Math.max(0, row - radius); y <= Math.min(ROWS - 1, row + radius); y++) {
      for (let x = column - radius; x <= column + radius; x++) {
        pixels.add(y * COLUMNS + (x + COLUMNS) % COLUMNS);
      }
    }
  }
  return pixels;
}

export function readPaintDraft(value: string | null): Map<number, string> {
  const draft = new Map<number, string>();
  if (!value) return draft;
  let entries: unknown;
  try {
    entries = JSON.parse(value);
  } catch {
    return draft;
  }
  if (!Array.isArray(entries)) return draft;
  for (const entry of entries) {
    if (!Array.isArray(entry)) continue;
    const [index, color] = entry;
    if (isPixelIndex(index) && isPixelColor(color)) {
      draft.set(index, color.toLowerCase());
    }
  }
  return draft;
}

export function formatPixelCount(count: number) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "pixel" : "pixels"}`;
}

export function formatDollarAmount(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function formatPixelPrice(count: number) {
  return formatDollarAmount(count * PIXEL_PRICE_CENTS);
}
