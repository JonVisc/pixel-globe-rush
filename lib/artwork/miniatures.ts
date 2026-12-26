// Each miniature has its own composition and drawing order. Coordinates are
// in a 100-unit square; the site determines the final number of cells.
type Order = "outward" | "down" | "up" | "across" | "around";
type Pen = ReturnType<typeof brushes>;
type Miniature = [name: string, order: Order, paint: (pen: Pen, seed: number) => void];

function brushes(c: CanvasRenderingContext2D) {
  c.scale(c.canvas.width / 100, c.canvas.height / 100);
  c.lineCap = c.lineJoin = "round";
  return {
    box(x: number, y: number, width: number, height: number, color: string) {
      c.fillStyle = color;
      c.fillRect(x, y, width, height);
    },
    dot(x: number, y: number, size: number, color: string) {
      c.beginPath();
      c.arc(x, y, size, 0, 2 * Math.PI);
      c.fillStyle = color;
      c.fill();
    },
    path(d: string, color: string, width = 0) {
      const shape = new Path2D(d);
      if (width) {
        c.strokeStyle = color;
        c.lineWidth = width;
        c.stroke(shape);
      } else {
        c.fillStyle = color;
        c.fill(shape);
      }
    }
  };
}

const cream = "#fff4c8";
const ink = "#140e23";
const miniatures: Miniature[] = [
  ["Last train home", "up", ({ box, dot }, seed) => {
    box(0, 8, 100, 80, "#612f85");
    box(0, 38, 100, 50, "#ff6477");
    dot(65, 43, 22, "#ffe691");
    for (let i = 0; i < 9; i++) {
      const top = 24 + (i * 29 + seed) % 46;
      box(i * 12, top, 13, 92 - top, ink);
      for (let y = top + 5; y < 84; y += 10) {
        if ((i + y) % 3) box(i * 12 + 3, y, 5, 5, cream);
      }
    }
  }],
  ["Three in a row", "down", ({ path, dot }) => {
    path("M34 4L32 96M66 7L69 93M5 33L93 35M8 68L94 65", cream, 5);
    path("M8 10L26 26M26 9L9 25M42 42L58 58M57 42L41 58M76 76L91 90M92 75L76 91", "#ff7366", 6);
    for (const [x, y] of [[50, 17], [17, 52], [83, 51]]) {
      dot(x, y, 11, "#50f9ef");
      dot(x, y, 5, "#1e5370");
    }
    path("M4 4L96 96", "#ffd92b", 3);
  }],
  ["Sea glass", "outward", ({ path }, seed) => {
    const colors = ["#005063", "#09aca7", "#b4ffc2", cream, "#ff895a"];
    for (let y = 0; y < 100; y += 20) for (let x = 0; x < 100; x += 20) {
      const i = (x / 10 + y / 20 + seed) % 5;
      path(`M${x} ${y}h20v20z`, colors[i]);
      path(`M${x} ${y}v20h20z`, colors[(i + 2) % 5]);
    }
  }],
  ["Long dog", "across", ({ path, dot }) => {
    path("M15 64L8 45M20 58V80M70 60V80M73 57L75 30H91", "#ffac54", 9);
    path("M16 54L68 57", "#ffac54", 19);
    path("M68 29L64 49", "#9d442c", 12);
    dot(78, 26, 3, ink);
    dot(93, 29, 5, ink);
    path("M69 44L80 44", "#f63147", 5);
  }],
  ["Side B", "down", ({ box, dot, path }) => {
    box(2, 13, 96, 74, ink);
    box(8, 20, 84, 47, cream);
    box(8, 46, 84, 10, "#ff754a");
    box(8, 56, 84, 8, "#e42958");
    path("M21 87L27 72H73L79 87Z", "#908391");
    box(23, 38, 54, 20, ink);
    for (const x of [32, 68]) {
      dot(x, 48, 7, cream);
      dot(x, 48, 3, ink);
    }
    path("M17 28L47 30L42 25L64 28", ink, 3);
  }],
  ["Dandelion", "outward", ({ path, dot }, seed) => {
    path("M56 95Q38 78 47 41M51 83L24 72", "#86e675", 5);
    for (let i = 0; i < 17; i++) {
      const a = i * 2.4;
      const r = 21 + (i + seed) % 12;
      const x = 47 + Math.cos(a) * r;
      const y = 38 + Math.sin(a) * r;
      path(`M47 38L${x} ${y}`, cream, 2);
      dot(x, y, 4, "#ffffff");
    }
    dot(47, 38, 9, "#ffe758");
    dot(89, 15, 4, cream);
  }],
  ["Shore break", "up", ({ path, dot }) => {
    dot(70, 31, 20, "#ff7d55");
    path("M0 86C43 93 38 3 96 49Q62 39 73 69Q82 83 100 79V96H0Z", "#09338a");
    path("M1 84C48 88 39 7 94 48Q59 31 55 64Q38 92 1 84Z", "#36d8eb");
    path("M32 71Q62 9 95 50L79 46L84 54L65 47L56 59L54 52Z", "#fffce4");
    path("M32 91L70 88M70 74Q79 87 95 84", "#89e6fa", 4);
  }],
  ["Lucky roll", "down", ({ box, dot }, seed) => {
    for (const [x, y, color] of [[4, 7, cream], [50, 48, "#ff6984"]] as const) {
      box(x, y, 45, 45, color);
      dot(x + 11, y + 11, 5, ink);
      dot(x + 34, y + 34, 5, ink);
      if (seed % 2) dot(x + 22, y + 22, 5, ink);
      if (x === 50) {
        dot(x + 11, y + 34, 5, ink);
        dot(x + 34, y + 11, 5, ink);
      }
    }
  }],
  ["One continuous line", "around", ({ path }) => {
    path("M52 51Q62 34 69 49C80 76 32 87 25 54C17 9 86 6 91 48C98 106 6 114 7 47Q8 19 35 8", "#e8ff37", 7);
  }],
  ["Window seat", "down", ({ box, dot, path }) => {
    box(8, 2, 84, 96, "#d09865");
    box(14, 8, 72, 84, "#1b215e");
    dot(67, 28, 14, cream);
    dot(61, 23, 12, "#1b215e");
    path("M13 72L30 48L47 68L62 54L86 78V92H13Z", "#636ee0");
    path("M48 8V94M11 49H87", "#e9ba77", 6);
    path("M32 94L34 66L41 72H49L56 65L60 94", ink);
  }],
  ["Flying paper", "across", ({ path }) => {
    path("M5 84Q43 99 32 69T12 73Q10 82 42 61", cream, 3);
    path("M7 41L95 7L69 87L46 58L30 72L31 50Z", "#ffffff");
    path("M31 50L95 7L42 56L30 72Z", "#88abdf");
  }],
  ["Target practice", "outward", ({ dot, path }) => {
    for (let i = 5; i > 0; i--) dot(46, 54, 8 * i, i % 2 ? "#ed344d" : cream);
    path("M46 54L87 13M73 25V10M73 25H92", ink, 6);
    path("M48 52L86 14", "#ffc52f", 3);
  }],
  ["Fireflies", "up", ({ box, dot, path }, seed) => {
    box(0, 0, 100, 100, "#12293e");
    for (let x = 0; x < 100; x += 10) {
      const y = 30 + (x * 7 + seed) % 53;
      path(`M${x} ${y}l-19 70h38z`, "#136055");
    }
    for (let i = 1; i < 18; i++) dot(i * 17 % 95, 8 + (seed + i * 39) % 87, i % 3 + 1, "#fffc69");
  }],
  ["Patch cable", "across", ({ path }) => {
    path("M4 53H21L32 37L44 70L57 9L68 91L77 43L84 54H97", "#69ff53", 7);
  }],
  ["A kid's garden", "up", ({ path, dot }) => {
    path("M5 90L96 85M20 84L15 36M54 87L49 23M80 85L83 49", "#85eb64", 6);
    for (const [x, y, color] of [[15, 36, "#f565a1"], [49, 23, "#ff554a"], [83, 49, "#e796ff"]] as const) {
      for (let i = 0; i < 5; i++) dot(x + Math.sin(i * 1.26) * 11, y + Math.cos(i * 1.26) * 11, 8, color);
      dot(x, y, 8, "#ffdc22");
    }
  }],
  ["Corner kick", "across", ({ box, dot, path }) => {
    box(0, 9, 100, 82, "#24844c");
    for (let i = 10; i < 100; i += 20) box(i, 9, 10, 82, "#35a151");
    path("M4 14H96V86H4ZM50 14V86M4 31H18V69H4M96 31H82V69H96M50 36A14 14 0 1 1 49 36Z", "#ffffff", 3);
    dot(61, 58, 6, ink);
    dot(60, 56, 3, cream);
  }],
  ["Bad hair day", "down", ({ path, dot }) => {
    path("M22 29L16 7L39 20L49 3L56 24L89 5L77 32L94 28", "#d6ff36", 6);
    path("M20 29Q6 85 49 91Q94 94 80 32", "#ff9b74", 7);
    dot(36, 49, 7, cream);
    dot(67, 46, 5, cream);
    path("M29 70L39 64L51 74L65 64L73 67", cream, 5);
  }],
  ["Bullseye bloom", "around", ({ dot }, seed) => {
    for (let i = 1; i < 73; i++) {
      const r = Math.sqrt(i) * 5;
      const a = i * 2.4 + seed;
      dot(50 + Math.cos(a) * r, 50 + Math.sin(a) * r, 5, ["#f4e459", "#f47759", "#f9a8e8"][i % 3]);
    }
  }],
  ["Tiny campsite", "up", ({ path, dot }) => {
    dot(30, 24, 16, "#ffd75a");
    path("M2 87L20 46L38 87ZM60 87L79 13L97 87Z", "#12986f");
    path("M14 89L48 34L90 89Z", "#ff6a2b");
    path("M50 36L61 89H35Z", ink);
    path("M45 35L70 87", cream, 4);
  }],
  ["Taped up", "down", ({ box, path }) => {
    box(12, 8, 76, 86, "#fff18c");
    box(33, 1, 35, 16, "#d3c6ac");
    path("M22 36L32 46L51 23M23 63H73M25 75H58", "#1558b2", 5);
  }],
  ["Lost key", "across", ({ dot, path }) => {
    dot(28, 29, 23, "#ffc82e");
    dot(28, 29, 12, "#1e5370");
    path("M42 44L89 90M70 68L83 55M84 80L94 70", "#ffc82e", 12);
    path("M11 30Q12 15 31 11", cream, 5);
  }],
  ["Paper snowflake", "outward", ({ path }) => {
    path("M50 3V97M10 26L90 74M10 74L90 26M35 12L50 26L65 12M35 88L50 74L65 88M9 43L29 38L22 16M9 57L29 62L22 84M91 43L71 38L78 16M91 57L71 62L78 84", "#abffff", 5);
  }],
  ["Color test", "across", ({ box }) => {
    ["#eeeeee", "#ffee00", "#00faff", "#00e947", "#f12ddd", "#ff2b2b", "#2436ff"].forEach((color, i) => {
      box(1 + i * 14, 13, 14, 55, color);
      box(1 + i * 14, 68, 14, 18, i % 2 ? cream : ink);
    });
  }],
  ["Snail mail", "across", ({ path, dot }) => {
    path("M8 81Q69 94 79 60M78 59L72 30M81 61L93 34", "#abe656", 8);
    dot(72, 28, 6, cream);
    dot(93, 32, 6, cream);
    dot(40, 55, 29, "#ed8964");
    path("M39 56Q53 38 55 57C56 85 8 71 26 41Q37 30 55 38", "#892444", 5);
  }],
  ["Rooftop antenna", "up", ({ path, box, dot }) => {
    path("M29 8L48 29L73 5", cream, 5);
    box(4, 26, 92, 64, "#df814d");
    box(11, 33, 62, 49, "#172036");
    path("M17 64L32 46L44 67L57 54L68 66", "#5bfdee", 5);
    dot(84, 41, 6, ink);
    dot(84, 61, 6, ink);
  }],
  ["Watermelon", "around", ({ path, dot }) => {
    path("M3 27H97C95 99 7 99 3 27", "#32d774");
    path("M9 27H91C88 88 13 88 9 27", cream);
    path("M13 27H87C81 81 16 81 13 27", "#ff405f");
    for (const x of [28, 49, 70]) dot(x, 37, 4, ink);
    dot(39, 50, 3, ink);
    dot(59, 50, 3, ink);
  }],
  ["Treasure trail", "across", ({ path, dot }) => {
    path("M67 12L92 39M90 13L65 38", "#ff654e", 9);
    for (let i = 0; i < 10; i++) dot(9 + 6 * i, 63 + 17 * Math.sin(i * 0.55), 4, cream);
  }],
  ["Hand-knit", "down", ({ box }, seed) => {
    for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
      const d = Math.abs(5 - x) + Math.abs(5 - y);
      box(x * 9, y * 9, 9, 9, ["#b21e45", cream, "#b21e45", "#192341"][(d + seed) % 4]);
    }
  }],
  ["Little comet", "across", ({ dot, path }) => {
    path("M4 34L75 48L8 51L78 52L23 69L81 62", "#fed35a", 6);
    dot(77, 55, 18, "#ff593d");
    dot(81, 54, 10, cream);
  }],
  ["Pencil club", "up", ({ path }) => {
    path("M10 90L18 61L74 5L96 27L39 82Z", "#ffd938");
    path("M10 90L18 61L39 82Z", cream);
    path("M10 90L14 75L25 86Z", ink);
    path("M60 19L74 5L96 27L81 42Z", "#fc7798");
    path("M25 65L62 28", "#eb801c", 6);
  }],
  ["Peak signal", "outward", ({ path, dot }) => {
    dot(50, 79, 9, "#3ef8cb");
    path("M30 60Q50 42 70 60M17 44Q50 15 83 44M6 29Q50 -9 94 29", "#3ef8cb", 8);
  }],
  ["Saturn's rings", "around", ({ path }) => {
    for (let i = 0; i < 5; i++) {
      const x = 9 + i * 13;
      path(`M${x} 45q23 -54 31 0t-31 0`, ["#fc659f", "#fffa59", "#8bffce", cream, "#ff8c44"][i], 4);
    }
  }],
  ["Pink skyline", "up", ({ box, dot }) => {
    dot(50, 47, 44, "#ffab58");
    for (let y = 30; y < 90; y += 11) box(0, y, 100, 4, "#1e5370");
    box(45, 23, 10, 73, ink);
    box(33, 37, 34, 12, ink);
    box(49, 2, 3, 28, ink);
    box(14, 68, 19, 28, ink);
    box(64, 53, 23, 43, ink);
  }],
  ["Blue whale", "across", ({ path, dot }) => {
    path("M3 48Q19 21 43 32Q66 39 76 59L74 32L66 15L82 25L96 11L89 38Q95 87 37 86Q2 85 3 48", "#61ccff");
    path("M7 64Q32 83 64 72Q39 101 7 64", cream);
    dot(23, 49, 5, ink);
  }],
  ["Hourglass", "down", ({ path, box }) => {
    path("M20 14L80 14L55 50L80 86H20L45 50Z", "#b9f0ff");
    path("M34 28H66L50 49L51 66L71 84H28L49 65L50 49Z", "#ec9934");
    box(9, 6, 82, 10, "#723725");
    box(9, 85, 82, 10, "#723725");
  }],
  ["Ink splat", "outward", ({ path, dot }, seed) => {
    path("M8 75L30 53L9 34L38 38L40 4L54 34L75 14L69 42L97 50L63 60L78 96L51 72L27 91L34 67Z", "#ef46b4");
    for (let i = 0; i < 9; i++) dot(7 + (seed + 23 * i) % 85, 5 + 13 * i % 88, i % 5 + 2, "#ef46b4");
  }]
];

export const miniatureNames = miniatures.map(([name]) => name);

export function drawMiniature(c: CanvasRenderingContext2D, position: number, seed: number) {
  const [name, order, paint] = miniatures[position];
  paint(brushes(c), seed);
  return { name, order };
}
