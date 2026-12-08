import { createHash } from "node:crypto";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";
import type { PixelEntry } from "@/lib/drawing";

const tileSize = 48;
const brands = [
  ["Atlas Signal", "A", "S", "#152c46", "#8dcbff", "#ff9c66"],
  ["Beacon Labs", "B", "L", "#302147", "#d6abff", "#64e7e0"],
  ["Solar Loop", "S", "L", "#452739", "#ffe08d", "#ff8fa4"],
  ["Lunar Atlas", "L", "A", "#16423b", "#c3f591", "#75dcff"]
] as const;
const glyphs: Record<string, string[]> = {
  A: [".###.", "#...#", "#####", "#...#", "#...#"],
  B: ["####.", "#...#", "####.", "#...#", "####."],
  L: ["#....", "#....", "#....", "#....", "#####"],
  S: [".####", "#....", ".###.", "....#", "####."]
};

function uuid(value: string) {
  const hex = createHash("sha256").update(value).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type BenchmarkArtwork = {
  owner_id: string;
  content_id: string;
  statement: string;
  website_url: string;
  pixels: PixelEntry[];
};

export function* benchmarkArtwork(eligible: Uint8Array, seed: number): Generator<BenchmarkArtwork> {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  }
  const tiles = [];
  for (let row = 0; row < ROWS; row += tileSize) {
    for (let col = 0; col < COLUMNS; col += tileSize) {
      let count = 0;
      for (let y = row; y < Math.min(row + tileSize, ROWS); y++) {
        for (let x = col; x < Math.min(col + tileSize, COLUMNS); x++) count += eligible[y * COLUMNS + x];
      }
      if (count) tiles.push({ row, col, dense: count >= tileSize * tileSize * 0.8, order: random() });
    }
  }
  // Start with legible badges. Fill fragmented coastlines and edge tiles toward saturation.
  tiles.sort((a, b) => Number(b.dense) - Number(a.dense) || a.order - b.order);

  for (const [position, tile] of tiles.entries()) {
    const company = Math.floor(position / 2) + 1;
    const [name, first, second, background, ink, accent] = brands[company % brands.length];
    const pixels: PixelEntry[] = [];
    for (let y = 0; y < tileSize && tile.row + y < ROWS; y++) {
      for (let x = 0; x < tileSize && tile.col + x < COLUMNS; x++) {
        const index = (tile.row + y) * COLUMNS + tile.col + x;
        if (!eligible[index]) continue;
        const glyphRow = Math.floor((y - 14) / 4);
        const left = glyphs[first][glyphRow]?.[Math.floor((x - 5) / 3)];
        const right = glyphs[second][glyphRow]?.[Math.floor((x - 27) / 3)];
        const border = (x === 2 || x === 45) && y >= 2 && y <= 45 || (y === 2 || y === 45) && x >= 2 && x <= 45;
        const stripe = y >= 38 && y <= 40 && x >= 12 && x <= 35;
        pixels.push([index, left === "#" || right === "#" ? ink : border || stripe ? accent : background]);
      }
    }
    yield {
      owner_id: uuid(`benchmark-owner-${company}`), content_id: uuid(`benchmark-content-${company}`),
      statement: `${name} ${company} · fictional benchmark company`,
      website_url: `https://example.invalid/${name.toLowerCase().replaceAll(" ", "-")}-${company}`,
      pixels
    };
  }
}
