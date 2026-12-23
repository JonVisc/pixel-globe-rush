import { ATLANTIC_CENTER } from "@/lib/atlantic-center";
import { COLUMNS, coordinateToCell } from "@/lib/pixel-grid";
import type { PaintedPixels } from "@/lib/pixel-paint";

// The disc, blue pixels, and orange accent from the header icon.
const logo = [
  "....BBBBB....",
  "..BBLLL..BB..",
  ".BLLLL..DDDB.",
  ".BLLL..DDDDB.",
  "BLLLL..DDDDDB",
  "BLLL....ADDDB",
  "B.LL.....ODDB",
  "B..L......DDB",
  "B..LL.....DDB",
  ".B..L.....DB.",
  ".B...L.....B.",
  "..BB.....BB..",
  "....BBBBB...."
];
const accentColor = "#ff6900";
const logoColors: Record<string, string> = {
  B: "#8dcbff", L: "#c6e6ff", D: "#4b85c9", O: accentColor, ".": "#102744"
};

const letters: Record<string, string[]> = {
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"]
};
const words = ["PIXEL", "GLOBE", "RUSH"];

function drawAtlanticWordmark(): PaintedPixels {
  const center = coordinateToCell(ATLANTIC_CENTER.lat, ATLANTIC_CENTER.lng);
  // These block dimensions look square near the wordmark's latitude.
  const columnsPerDot = 4;
  const rowsPerDot = 3;
  const iconGap = 3;
  const wordGap = 3;
  const width = logo[0].length + iconGap + (words.length - 1) * wordGap + words.reduce((total, word) =>
    total + [...word].reduce((length, letter) => length + letters[letter][0].length, word.length - 1), 0);
  const west = center.col - Math.floor(width * columnsPerDot / 2);
  const north = center.row - Math.floor(logo.length * rowsPerDot / 2);
  const pixels = new Map<number, string>();

  function paintBlock(col: number, row: number, width: number, height: number, color: string) {
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) pixels.set((row + dy) * COLUMNS + col + dx, color);
    }
  }

  function paintDot(x: number, y: number, color: string) {
    paintBlock(west + x * columnsPerDot, north + y * rowsPerDot, columnsPerDot, rowsPerDot, color);
  }

  logo.forEach((line, y) => {
    const start = line.indexOf("B");
    const end = line.lastIndexOf("B");
    for (let x = start; x <= end; x++) {
      if (line[x] === "A") {
        paintBlock(west + x * columnsPerDot - 1, north + y * rowsPerDot - 1, 5, 4, logoColors.O);
      } else {
        paintDot(x, y, logoColors[line[x]]);
      }
    }
  });

  let cursor = logo[0].length + iconGap;
  for (const word of words) {
    const color = word === "RUSH" ? "#8dcbff" : "#e9f2fc";
    for (const letter of word) {
      const glyph = letters[letter];
      glyph.forEach((line, y) => {
        for (let x = 0; x < line.length; x++) {
          if (line[x] === "#") paintDot(cursor + x, y + 3, color);
        }
      });
      cursor += glyph[0].length + 1;
    }
    cursor += wordGap - 1;
  }
  return pixels;
}

export const atlanticWordmark = drawAtlanticWordmark();

export function isAtlanticAccent(index: number, color: string) {
  return color === accentColor && atlanticWordmark.get(index) === accentColor;
}
