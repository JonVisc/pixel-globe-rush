import { drawNeighborhood, drawTrial } from "@/lib/artwork/neighborhood";
import { drawMiniature } from "@/lib/artwork/miniatures";
import { artwork } from "@/lib/artwork/catalog";
import { createCanvasContext } from "@/lib/canvas";
import { COLUMNS } from "@/lib/pixel-grid";
import type { PixelEntry } from "@/lib/drawing";
import type { Site } from "@/lib/simulation/locations";

export function rasterize(id: number, site: Site) {
  const { width, height, left, top } = site;
  const context = createCanvasContext(width, height);
  if (!context) return;
  let name: string;
  let order: ReturnType<typeof drawMiniature>["order"] = "across";
  if (site.trial) {
    name = drawTrial(context, site.trial, id);
    order = "down";
  } else if (site.format === "illustration") {
    const art = artwork(id);
    name = art.name;
    context.translate(width / 2, height / 2);
    context.scale((art.flip ? -width : width) / 72, height / 72);
    context.rotate(art.angle * Math.PI / 180);
    context.translate(-32, -32);
    for (const { color, path } of art.layers) {
      context.fillStyle = color;
      context.fill(new Path2D(path));
    }
  } else if (site.format === "miniature") {
    ({ name, order } = drawMiniature(context, site.position, id));
  } else {
    name = drawNeighborhood(context, site.format, site.position, id % 11);
  }
  const { data } = context.getImageData(0, 0, width, height);
  const outline: PixelEntry[] = [];
  const fills = new Map<string, PixelEntry[]>();
  const highlights: PixelEntry[] = [];
  const dots: PixelEntry[] = [];
  const ordered: { pixel: PixelEntry; rank: number }[] = [];
  const opaque = (offset: number) => data[offset + 3] >= 120;
  // Serpentine rows mimic a back-and-forth brush. Finish each hue before
  // switching colors and leave the bright glints for the last pass.
  for (let y = 0; y < height; y++) {
    for (let step = 0; step < width; step++) {
      const x = y % 2 ? width - 1 - step : step;
      const index = (top + y) * COLUMNS + left + x;
      const offset = 4 * (y * width + x);
      if (!opaque(offset)) {
        if (site.format === "illustration" && (x + y) % 4 === 0 && [4, -4, width * 4, -width * 4].some((d) => opaque(offset + d))) {
          dots.push([index, "#bad9de"]);
        }
        continue;
      }
      const [r, g, b] = [data[offset], data[offset + 1], data[offset + 2]];
      const hex = "#" + ((r << 16) | (g << 8) | b).toString(16).padStart(6, "0");
      const pixel: PixelEntry = [index, hex];
      if (site.format !== "illustration") {
        const u = (x + 0.5) / width - 0.5;
        const v = (y + 0.5) / height - 0.5;
        let rank = x;
        if (order === "down") rank = y;
        if (order === "up") rank = -y;
        if (order === "outward") rank = u * u + v * v;
        if (order === "around") rank = Math.atan2(v, u);
        ordered.push({ pixel, rank });
      } else if (r + g + b < 200) outline.push(pixel);
      else if (r + g + b > 680) highlights.push(pixel);
      else {
        if (!fills.has(hex)) fills.set(hex, []);
        fills.get(hex)!.push(pixel);
      }
    }
  }
  const strokes = site.format === "illustration"
    ? [...outline, ...[...fills.values()].sort((a, b) => b.length - a.length).flat(), ...highlights]
    : ordered.sort((a, b) => a.rank - b.rank).map(({ pixel }) => pixel);
  return { id, name, site, dots, strokes };
}

export type Illustration = NonNullable<ReturnType<typeof rasterize>>;
