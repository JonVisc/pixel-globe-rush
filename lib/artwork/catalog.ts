import { designs, dot } from "@/lib/artwork/designs";
import type { Layer } from "@/lib/artwork/designs";

const palettes = [
  ["#ff8364", "#bd4265", "#ffca53", "#8ae0ac"],
  ["#47cfbc", "#197f9e", "#ff9358", "#ffe38d"],
  ["#b49af5", "#7557ba", "#ffb462", "#8df3e5"],
  ["#ffc958", "#e07939", "#f85479", "#99dfc5"],
  ["#78baff", "#4765c7", "#ffd064", "#c4f6ff"],
  ["#ff8bb8", "#c54886", "#badd6b", "#ffe48e"],
  ["#a2dc78", "#449e75", "#ff805d", "#ffe397"],
  ["#f69e50", "#c55343", "#6adecd", "#f8eba7"]
];

const poses: { angle: number; flip: boolean; details: Layer[] }[] = [
  { angle: 0, flip: false, details: [["light", "M52 3L54 8L59 10L54 12L52 17L50 12L45 10L50 8Z"]] },
  { angle: -10, flip: true, details: [["accent", dot(8, 10, 4) + dot(14, 5, 2)]] },
  { angle: 9, flip: false, details: [["paper", "M4 38L14 41L3 42ZM5 46L15 46L6 50Z"]] },
  { angle: 0, flip: true, details: [["accent", "M44 11L43 3L49 7L53 1L55 8L62 6L57 14Z"]] },
  { angle: -6, flip: false, details: [["accent", "M9 12C1 5 1 16 9 20C17 16 17 5 9 12Z"], ["paper", dot(57, 48, 3)]] }
];

export const variantsPerDesign = palettes.length * poses.length;
export const artworkCount = designs.length * variantsPerDesign;

export function artwork(id: number) {
  const design = designs[Math.floor(id / variantsPerDesign)];
  const [base, shade, accent, light] = palettes[id % palettes.length];
  const pose = poses[Math.floor(id / palettes.length) % poses.length];
  const colors = { ink: "#172543", paper: "#fff5d6", base, shade, accent, light };
  const layers = [...design.layers, ...pose.details].map(([key, path]) => ({ color: colors[key], path }));
  return { name: design.name, angle: pose.angle, flip: pose.flip, layers };
}

export function artworkSvg(id: number) {
  const { name, angle, flip, layers } = artwork(id);
  const body = layers.map(({ color, path }) => `<path fill="${color}" d="${path}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><title>${name}</title><g transform="translate(36 36) rotate(${angle}) scale(${flip ? -1 : 1} 1) translate(-32 -32)">${body}</g></svg>`;
}
