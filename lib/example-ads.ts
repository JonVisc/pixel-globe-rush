import { COLUMNS, coordinateToCell } from "@/lib/pixel-grid";
import photos from "@/data/example-ad-photos.json";

type AdLocation = {
  continent: string;
  lat: number;
  lon: number;
  name: string;
  nameColor: string;
};

type LogoAd = AdLocation & {
  columnsPerDot: number;
  rowsPerDot: number;
  namePosition: "left" | "right" | "above" | "below";
  art: string[];
  colors: Record<string, string>;
};

type PhotoAd = AdLocation & {
  photo: { width: number; height: number; rows: string[] };
  captionBackground: string;
};

type ExampleAd = LogoAd | PhotoAd;

export const EXAMPLE_AD_OUTLINE = "#aec4d3";

const lettering: Record<string, string[]> = {
  A: [".@.", "@.@", "@@@", "@.@", "@.@"],
  B: ["@@.", "@.@", "@@.", "@.@", "@@."],
  D: ["@@.", "@.@", "@.@", "@.@", "@@."],
  E: ["@@@", "@..", "@@.", "@..", "@@@"],
  F: ["@@@", "@..", "@@.", "@..", "@.."],
  I: ["@", "@", "@", "@", "@"],
  J: ["..@", "..@", "..@", "@.@", ".@."],
  K: ["@.@", "@@.", "@..", "@@.", "@.@"],
  L: ["@..", "@..", "@..", "@..", "@@@"],
  M: ["@...@", "@@.@@", "@.@.@", "@...@", "@...@"],
  N: ["@..@", "@@.@", "@.@@", "@..@", "@..@"],
  O: [".@.", "@.@", "@.@", "@.@", ".@."],
  R: ["@@.", "@.@", "@@.", "@.@", "@.@"],
  S: [".@@", "@..", ".@.", "..@", "@@."],
  T: ["@@@", ".@.", ".@.", ".@.", ".@."],
  U: ["@.@", "@.@", "@.@", "@.@", "@@@"],
  V: ["@.@", "@.@", "@.@", "@.@", ".@."],
  " ": [".", ".", ".", ".", "."]
};

export const exampleAdLocations: ExampleAd[] = [
  {
    continent: "North America", lat: 41, lon: -102, columnsPerDot: 6, rowsPerDot: 5,
    name: "JETLO", namePosition: "right", nameColor: "#ffdf94",
    // A launch poster with a diagonal rocket and three exhaust stripes.
    colors: { ".": "#231948", s: "#ffdd94", w: "#fff4e2", r: "#fa6f76", b: "#71caff", f: "#ffb052", p: "#ff639f" },
    art: [
      "...s.............s........",
      "..........s..........rr...",
      "...................rrwr...",
      "..s..............rrwwrr...",
      "...............rrwbbwrr...",
      ".............rrwwbwwr.....",
      ".........r..rwwwwwr....s..",
      ".........rrrwwwwr.........",
      "...s.....rrwwrfr..........",
      "......fffrwwrfr.......s...",
      "...ffff..prrrr............",
      ".ffff...ppp.....s.........",
      ".....pppp................."
    ]
  },
  {
    continent: "South America", lat: -12, lon: -57,
    name: "VERDIA", nameColor: "#e9f8d6", captionBackground: "#193518", photo: photos.verdia
  },
  {
    continent: "Europe", lat: 54, lon: 39, columnsPerDot: 8, rowsPerDot: 4,
    name: "SIDE B", namePosition: "below", nameColor: "#e6cfff",
    // A record-store badge with grooves, a paper label, and an equalizer.
    colors: { ".": "#352854", v: "#7956c5", w: "#dec7ff", k: "#18172a", h: "#45425d", y: "#ffcb66", p: "#fb809b" },
    art: [
      "vvvvvvvvvvvwvvvvvvvvvvv",
      "v..........w..........v",
      "v...kkkk...w...p......v",
      "v..khhhkk..w...p...p..v",
      "v.khkyyhkk.w.p.p...p..v",
      "v.khyykhkk.w.p.ppp.p..v",
      "v.kkhyhhkk.w.ppppppp..v",
      "v..kkhkkk..w.ppppppp..v",
      "v...kkkk...w..........v",
      "vvvvvvvvvvvwvvvvvvvvvvv"
    ]
  },
  {
    continent: "Africa", lat: 16, lon: 19, columnsPerDot: 8, rowsPerDot: 5,
    name: "SUNLOOM", namePosition: "above", nameColor: "#ffe3a2",
    // A striped sunset behind dunes.
    colors: { ".": "#3e2952", s: "#ffdf86", a: "#ffae66", r: "#e77374", d: "#a74760", n: "#663952", w: "#ffc98b" },
    art: [
      "............sss...........",
      "..........sssssss.........",
      ".........aaaaaaaaa........",
      "...w.....sssssssss....w...",
      ".........aaaaaaaaa........",
      ".........rrrrrrrrr........",
      "...........rrrrr.....rr...",
      ".....rrr........rrrrrrrrr.",
      "...rrrrrrrrr.rrrrrrrrrrrrr",
      "rdddddddddddddddrrrrrrrrrr",
      "ddddddddddddddnnnnnnnnrrrr",
      "nnnnnnnnnnnnnnnnnnnnnnnnnn"
    ]
  },
  {
    continent: "Asia", lat: 44, lon: 98, columnsPerDot: 6, rowsPerDot: 5,
    name: "KOILAB", namePosition: "left", nameColor: "#ffcfb6",
    // Two koi moving in opposite directions through water lilies.
    colors: { ".": "#242956", w: "#ffe0bc", r: "#ff7960", k: "#45334f", b: "#497faf", c: "#78cde4", g: "#8ab98c", p: "#f1a4cb" },
    art: [
      "....b...........gpg.......",
      "...b.b.........ggg.......b",
      "...........rrww....r......",
      "....wwr..rwwrrkw..rr......",
      ".....rwwwrrrwwwwrrr.......",
      "......rwwwwrrrrww.........",
      "...b....r..wwr.....c......",
      ".............ww..r........",
      ".......rrrrwwwwrrwrr......",
      ".....rrwwkwrrrr....wrr....",
      ".....r...wwr..............",
      "..gpg.................b...",
      "..ggg.......c........b.b.."
    ]
  },
  {
    continent: "Australia", lat: -25, lon: 134,
    name: "TIDORA", nameColor: "#dcfff8", captionBackground: "#123c49", photo: photos.tidora
  },
  {
    continent: "Antarctica", lat: -73, lon: 110, columnsPerDot: 5, rowsPerDot: 4,
    name: "FROVIK", namePosition: "right", nameColor: "#d1f3ff",
    // A frost pattern arranged around three crystalline stars.
    colors: { ".": "#334576", i: "#79cbe6", w: "#eef9ff", p: "#a89ff2" },
    art: [
      "...i........w........i...",
      ".i.i.i....p.w.p....i.i.i.",
      "..www......www......www..",
      "iiwwwii..wwwwwww..iiwwwii",
      "..www......www......www..",
      ".i.i.i....p.w.p....i.i.i.",
      "...i........w........i..."
    ]
  }
];

function wordmarkRows(name: string) {
  return Array.from({ length: 5 }, (_, row) => [...name].map((letter) => lettering[letter][row]).join("."));
}

function logoRows({ art, name, namePosition }: LogoAd) {
  const wordmark = wordmarkRows(name);
  const artWidth = Math.max(...art.map((row) => row.length));
  const nameWidth = wordmark[0].length;

  if (namePosition === "above" || namePosition === "below") {
    const width = Math.max(artWidth, nameWidth);
    const centerRows = (rows: string[], rowWidth: number) =>
      rows.map((line) => ".".repeat(Math.floor((width - rowWidth) / 2)) + line.padEnd(rowWidth, "."));
    const icon = centerRows(art, artWidth);
    const label = centerRows(wordmark, nameWidth);
    const gap = ".".repeat(width);
    return namePosition === "above" ? [...label, gap, ...icon] : [...icon, gap, ...label];
  }

  const nameTop = Math.floor((art.length - wordmark.length) / 2);
  return art.map((line, row) => {
    const label = wordmark[row - nameTop] ?? ".".repeat(nameWidth);
    const icon = line.padEnd(artWidth, ".");
    return namePosition === "left" ? label + ".." + icon : icon + ".." + label;
  });
}

function drawTile({ lat, lon }: AdLocation, width: number, height: number, frameWidth: number, frameHeight: number,
  colorAt: (x: number, y: number) => string) {
  const center = coordinateToCell(lat, lon);
  const west = center.col - Math.floor(width / 2);
  const north = center.row - Math.floor(height / 2);
  const pixels = new Map<number, string>();

  for (let y = -frameHeight; y < height + frameHeight; y++) {
    for (let x = -frameWidth; x < width + frameWidth; x++) {
      const border = x < 0 || x >= width || y < 0 || y >= height;
      if (border && (Math.floor(x / frameWidth) + Math.floor(y / frameHeight)) % 2 !== 0) continue;
      pixels.set((north + y) * COLUMNS + west + x, border ? EXAMPLE_AD_OUTLINE : colorAt(x, y));
    }
  }
  return pixels;
}

export function drawExampleAd(example: ExampleAd) {
  if ("photo" in example) {
    const { photo, captionBackground, name, nameColor } = example;
    const wordmark = wordmarkRows(name);
    const scale = 2;
    const captionPadding = 3;
    const labelLeft = Math.floor((photo.width - wordmark[0].length * scale) / 2);
    const tileHeight = photo.height + wordmark.length * scale + 2 * captionPadding;
    const rows = photo.rows.map((row) => atob(row));
    return drawTile(example, photo.width, tileHeight, 4, 3, (x, y) => {
      if (y >= photo.height) {
        const labelRow = Math.floor((y - photo.height - captionPadding) / scale);
        const labelColumn = Math.floor((x - labelLeft) / scale);
        return wordmark[labelRow]?.[labelColumn] === "@" ? nameColor : captionBackground;
      }
      const channel = x * 3;
      const rgb = rows[y].charCodeAt(channel) * 65536 + rows[y].charCodeAt(channel + 1) * 256 + rows[y].charCodeAt(channel + 2);
      return `#${rgb.toString(16).padStart(6, "0")}`;
    });
  }

  const { columnsPerDot, rowsPerDot, colors, nameColor } = example;
  const art = logoRows(example);
  const width = Math.max(...art.map((line) => line.length)) * columnsPerDot;
  const height = art.length * rowsPerDot;
  return drawTile(example, width, height, columnsPerDot, rowsPerDot, (x, y) => {
    const mark = art[Math.floor(y / rowsPerDot)][Math.floor(x / columnsPerDot)];
    return mark === "@" ? nameColor : colors[mark ?? "."];
  });
}

export const exampleAdPixels = new Map<number, string>();
export const photoAdPixelIndices = new Set<number>();
for (const example of exampleAdLocations) {
  for (const [index, color] of drawExampleAd(example)) {
    exampleAdPixels.set(index, color);
    if ("photo" in example) photoAdPixelIndices.add(index);
  }
}
