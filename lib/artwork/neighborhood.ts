// Fictional signs and personal marks. The layouts use the same cell canvas as
// the vector pieces, so every visible mark is still individually paintable.
type Board = [headline: string, detail: string, paper: string, ink: string, accent: string];
const boards: Board[] = [
  ["TOW", "24 HR SERVICE", "#ffdc17", "#171717", "#ca2419"],
  ["BAGELS", "HOT • FRESH", "#fff4c6", "#b62b14", "#226332"],
  ["AREPAS", "", "#162fa3", "#ffffff", "#fecc28"],
  ["PIES", "BAKED DAILY", "#a02131", "#fff6d6", "#ffd689"],
  ["FIX PCs", "WE COME TO YOU", "#060a09", "#4dff68", "#ffffff"],
  ["PIZZA", "TWO FOR ONE", "#f7efd7", "#c31322", "#138348"],
  ["قهوة", "طازجة", "#281331", "#ff579f", "#55ebff"],
  ["BICIS", "TALLER", "#ff7e21", "#12111b", "#ffefbd"],
  ["CAFÉ", "DO BAIRRO", "#174f36", "#ffebaa", "#fff9de"],
  ["چای", "تازه", "#643892", "#ffffff", "#ffcc0d"],
  ["MOTEL", "VACANCY", "#126a91", "#fffbdc", "#ffd56e"],
  ["MOW", "LAWNS • HEDGES", "#e8ff8e", "#07502d", "#267f36"],
  ["SOCKS", "3 FOR $5", "#ff3e79", "#ffffff", "#230e31"],
  ["ДИСКО", "ПТ 21:00", "#230e48", "#ffed59", "#ff6ea8"],
  ["MANGO", "JUICE", "#ffb827", "#402500", "#226a32"],
  ["RADIO", "FM 00.0", "#031929", "#61e9fe", "#f9fcfc"],
  ["TOOLS", "BUY + SELL", "#ffec4a", "#101011", "#e23e12"],
  ["TEA", "THE GOOD STUFF", "#fff9ed", "#334710", "#c85318"],
  ["PET SITS", "", "#70392d", "#ffe3bb", "#ffffff"],
  ["NOODLES", "LATE NIGHT", "#c12e21", "#fffdeb", "#ffdf48"],
  ["PRINT", "COPY • FAX", "#ffffff", "#181818", "#df231a"],
  ["SURF", "BOARD REPAIR", "#084779", "#f2faff", "#79e6cd"],
  ["HATS", "SINCE '09", "#f5d8a4", "#552d20", "#8d371d"],
  ["ICE", "BY THE BAG", "#d4ffff", "#002ba7", "#4488fa"]
];

type Brush = CanvasRenderingContext2D;

// Fit the ink bounds rather than the font's line box. Some signs are only
// a dozen pixels tall on the grid.
function lettering(c: Brush, text: string, font: string, color: string, x: number, y: number, w: number, h: number) {
  c.save();
  c.font = font;
  c.direction = /[\u0600-\u06ff]/u.test(text) ? "rtl" : "ltr";
  c.textAlign = "left";
  const bounds = c.measureText(text);
  const width = bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight;
  const height = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
  c.translate(x, y);
  c.scale(w / Math.max(1, width), h / Math.max(1, height));
  c.fillStyle = color;
  c.fillText(text, bounds.actualBoundingBoxLeft, bounds.actualBoundingBoxAscent);
  c.restore();
}

const fonts = ["900 60px Arial", "bold 60px Georgia", "bold 60px monospace", "italic 900 60px Arial"];
function sign(c: Brush, index: number, w: number, h: number, variant: number) {
  const [headline, detail, paper, ink, accent] = boards[index % boards.length];
  const edge = Math.max(1, Math.round(Math.min(w / 18, h / 12)));
  const style = (index + variant) % 6;
  c.fillStyle = style === 2 ? accent : ink;
  c.fillRect(0, 0, w, h);
  c.fillStyle = paper;
  c.fillRect(edge, edge, w - 2 * edge, h - 2 * edge);
  if (style === 1 || style === 5) {
    c.strokeStyle = accent;
    c.lineWidth = Math.max(1, edge / 2);
    if (style === 5) c.setLineDash([edge, edge]);
    c.strokeRect(2 * edge, 2 * edge, w - 4 * edge, h - 4 * edge);
    c.setLineDash([]);
  }
  const subline = detail && h >= 23 && w >= 45 && style !== 5;
  const inset = style === 1 || style === 5 ? 0.24 : 0.15;
  const bottom = subline ? 0.54 : 1 - inset;
  lettering(c, headline, fonts[(index + variant) % fonts.length], ink, w * 0.085, h * inset, w * 0.83, h * (bottom - inset));
  if (subline) {
    if (style === 0 || style === 3) {
      c.fillStyle = ink;
      c.fillRect(0, Math.round(h * 0.62), w, Math.ceil(h * 0.38));
    }
    lettering(c, detail, "bold 40px Arial", style === 0 || style === 3 ? paper : accent,
      w * 0.12, h * 0.68, w * 0.76, h * (style === 1 ? 0.11 : 0.17));
  }
  return headline;
}

// Deliberately uneven hand-drawn paths. These don't share a palette, keyline,
// or badge with the illustrated pieces.
const sketches = [
  ["Hi!", "#faff20", "M9 18L12 83M45 17L42 78M13 49L43 46M63 43L62 79M62 22L62 25M86 15L83 58M82 78L82 80"],
  ["Happy face", "#fff022", "M50 9C-5 3 -9 97 53 91C103 94 109 6 46 9M31 31L32 44M66 29L64 42M23 57Q49 99 77 54"],
  ["Just a cat", "#ffedcc", "M15 40L14 8L36 27L61 25L84 11L82 42Q100 88 53 88Q2 90 15 40M30 44L31 49M67 43L65 48M44 58L52 62L57 58M52 62L51 70M6 59L30 63M7 76L31 69M70 61L95 55M69 68L94 75"],
  ["Love you", "#ff4262", "M45 83C32 63 -4 49 12 22Q25 1 48 32Q69 -2 87 23C98 42 66 73 45 87M22 28L29 23"],
  ["Stick person", "#ffffff", "M49 9C27 9 35 37 48 36C66 38 70 9 49 9M49 37L45 65L27 90M45 65L70 91M12 29L47 50L86 23"],
  ["My house", "#f9d38d", "M7 51L46 12L93 47L17 48L20 89L81 87L82 49M40 87L39 62L56 61L57 84M70 29L70 12L79 12L80 36"],
  ["Star", "#ffcd2c", "M32 91L49 8L76 89L9 37L91 31L26 90"],
  ["Tiny bicycle", "#86ffca", "M23 49A20 20 0 1 0 24 49M77 48A20 20 0 1 0 78 48M23 69L39 33L51 67L23 69M51 67L67 34L40 34M77 69L63 17L77 14M29 28H45"],
  ["My mountains", "#ffffff", "M5 83L31 27L57 84L94 84L67 21L44 57M20 49L30 55L37 42M56 39L66 47L73 36M9 84L57 84"],
  ["A little ghost", "#e9eaff", "M13 87L15 39C16 0 82 2 83 43L89 88L68 73L54 88L36 73L14 89M35 33V45M62 32V44M40 59Q52 65 62 55"],
  ["Here!", "#ff9531", "M8 58L85 37M54 18L90 36L68 68M8 68L77 47"],
  ["Fish", "#51f0fa", "M9 50Q44 4 73 48L92 27L88 75L70 50Q39 95 9 50M28 43L29 44M40 37Q52 49 41 63"]
];

function sketch(c: Brush, index: number, width: number, height: number, variant: number) {
  const [name, color, path] = sketches[index % sketches.length];
  c.save();
  const size = Math.min(width, height * 1.25) * [0.8, 1, 0.65, 0.94][variant % 4];
  c.translate(width / 2, height / 2);
  c.rotate((variant % 5 - 2) * 0.07);
  c.scale(size / 100, Math.min(height, size) / 100);
  c.translate(-50, -50);
  c.lineWidth = 5 + variant % 5;
  c.lineJoin = "round";
  c.lineCap = "round";
  c.strokeStyle = color;
  c.stroke(new Path2D(path));
  c.restore();
  return name;
}

const notes = ["M + J", "HI MOM", "ZED", "BRB", "42", "LOL", "GO TEAM", "JEN!", "OK", "why?", "I WAS HERE", "N+K", "v1.0", "woof", "hola", "!!!"];
function note(c: Brush, index: number, w: number, h: number) {
  const text = notes[index % notes.length];
  const color = ["#ffed3b", "#ffffff", "#ff6993", "#86ffb9", "#0affed"][index % 5];
  const letterWidth = w * 0.9 / text.length;
  const height = Math.min(h * 0.63, letterWidth * 1.5);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === " ") continue;
    const wobble = Math.sin(index + 7 * i);
    lettering(c, text[i], fonts[index % 4], color, w * 0.05 + i * letterWidth, (h - height) / 2 + wobble * height * 0.12,
      letterWidth * 0.85, height * (1 + 0.09 * wobble));
  }
  return text;
}

function patch(c: Brush, index: number, w: number, h: number) {
  // Small, uneven plots, like several people sharing a corner of the map.
  if (index % 4 === 1) {
    // A horizontal shop sign with a couple of scribbles squeezed in below.
    const band = Math.round(h * 0.43);
    sign(c, 17 + index % 7, w, band, index);
    c.save();
    c.translate(0, band + 2);
    sketch(c, index, w * 0.4, h - band - 2, index);
    c.translate(Math.round(w * 0.42), 0);
    note(c, index + 9, w * 0.56, h - band - 2);
    c.restore();
    return "Shop sign and notes";
  }
  if (index % 4 === 2) {
    // A homemade vertical stripe of colors with an offset classified ad.
    const strip = Math.floor(w * 0.17);
    const colors = ["#ed303f", "#ff9b1f", "#ffe640", "#73d74a", "#4ea1f6", "#bd75ed"];
    colors.forEach((color, i) => {
      c.fillStyle = color;
      c.fillRect(i % 2, i * Math.floor(h / 6), strip, Math.floor(h / 6));
    });
    c.save();
    c.translate(strip + 4, 0);
    note(c, index, w - strip - 4, h * 0.4);
    c.translate(0, Math.round(h * 0.48));
    sign(c, index + 15, w - strip - 4, Math.floor(h * 0.45), index);
    c.restore();
    return "Rainbow classifieds";
  }
  const split = Math.round(w * (index % 2 ? 0.63 : 0.41));
  const top = Math.round(h * 0.48);
  sign(c, index + 9, split, top, index);
  c.save();
  c.translate(split + 2, 0);
  sketch(c, index + 4, w - split - 2, top, index);
  c.restore();
  c.save();
  c.translate(0, top + 2);
  if (index % 3) {
    note(c, index + 6, split - 2, h - top - 2);
  } else {
    const side = Math.floor(Math.min(split, h - top - 2) / 6);
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 6; x++) {
        c.fillStyle = (x + y) % 2 ? "#171420" : "#ff6ccc";
        c.fillRect(x * side, y * side, side, side);
      }
    }
  }
  c.translate(split, 0);
  sign(c, index + 18, w - split, h - top - 2, index + 1);
  c.restore();
  return "Neighborhood wall";
}

export type Format = "illustration" | "sign" | "sketch" | "note" | "patch";

export function drawNeighborhood(c: Brush, format: Exclude<Format, "illustration">, position: number, variation: number) {
  const { width, height } = c.canvas;
  switch (format) {
    case "sign": return sign(c, position, width, height, variation);
    case "sketch": return sketch(c, position, width, height, variation);
    case "note": return note(c, position + variation, width, height);
    case "patch": return patch(c, position + variation, width, height);
  }
}

// Leave the canvas bare between marks so the underlying land shows through.
const trials = {
  loops: "M5 45 Q19 11 31 37 T49 43 C61 3 14 6 19 58 S88 80 75 25 Q70 7 62 55 T96 39",
  face: "M15 71 Q-5 23 33 13 T86 27 M33 34 l-2 9 M61 31 l2 12 M24 56 Q45 81 69 54 M77 68 L91 85",
  swatches: "M8 16 l32 2 -28 8 23 1 M52 10 l-6 29 14 -24 -3 20 M19 52 l53 -9 -45 20 56 -8 M65 67 l19 14",
};

export function drawTrial(c: Brush, trial: string, seed: number) {
  const { width, height } = c.canvas;
  const colors = ["#ffe25a", "#ff849d", "#70ffd3", "#ffffff", "#b7a2ff", "#ff9948"];
  const ink = colors[seed % colors.length];
  const accent = colors[(seed + 2) % colors.length];
  const doodle = trial === "loops" || trial === "face" || trial === "swatches";
  if (!doodle) {
    lettering(c, trial, fonts[seed % fonts.length], ink, width * 0.06, height * 0.09,
      width * 0.83, height * (0.33 + seed % 3 * 0.06));
  }
  c.scale(width / 100, height / 100);
  c.lineCap = "round";
  c.lineJoin = "round";
  c.lineWidth = 4 + seed % 5;
  c.strokeStyle = doodle ? ink : accent;
  const scribbles = [
    "M8 66 L78 58 27 70 59 67",
    "M28 64 q8 -13 15 0 t15 0 t15 0",
    "M15 60 l-1 3 M34 59 l1 4 M11 71 q13 12 25 -2",
    "M66 73 C36 56 59 51 66 62 C78 43 91 64 66 73",
  ];
  c.stroke(new Path2D(doodle ? trials[trial] : scribbles[seed % scribbles.length]));
  c.fillStyle = accent;
  for (let i = 0; i < 7; i++) {
    c.fillRect((seed * 13 + 17 * i) % 95, 58 + (seed + i * i) % 38, 4 + i % 3, 5);
  }
  return doodle ? "Brush test" : trial;
}
