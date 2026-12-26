import { useEffect, useRef, useState } from "react";
import { rasterize } from "@/lib/artwork/raster";
import type { Illustration } from "@/lib/artwork/raster";
import { createCanvasContext } from "@/lib/canvas";
import { COLUMNS } from "@/lib/pixel-grid";
import type { PaintedPixels } from "@/lib/pixel-paint";
import { placeArtwork, visibleDemoSites } from "@/lib/simulation/locations";
import { artistState, miniatureState } from "@/lib/simulation/schedule";

export type DemoTile = {
  art: Illustration;
  progress: number;
  drawing: boolean;
  pixels: PaintedPixels;
  canvas: HTMLCanvasElement;
};

function renderTile(art: Illustration, progress: number, drawing: boolean): DemoTile | undefined {
  const { width, height, left, top } = art.site;
  const context = createCanvasContext(width, height);
  if (!context) return;
  const pixels = new Map(art.dots);
  const length = Math.floor(art.strokes.length * progress);
  for (let i = 0; i < length; i++) {
    const [index, color] = art.strokes[i];
    pixels.set(index, color);
  }
  if (drawing && length) {
    const tip = art.strokes[length - 1][0];
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = tip % COLUMNS - left + dx;
        const y = Math.floor(tip / COLUMNS) - top + dy;
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        const distance = Math.abs(dx) + Math.abs(dy);
        if (distance <= 4) pixels.set(tip + dx + dy * COLUMNS, distance < 3 ? "#ffffff" : "#f7ac44");
      }
    }
  }
  for (const [index, color] of pixels) {
    context.fillStyle = color;
    context.fillRect(index % COLUMNS - left, Math.floor(index / COLUMNS) - top, 1, 1);
  }
  return { art, progress, drawing, pixels, canvas: context.canvas };
}

const empty: DemoTile[] = [];

export function useDemoArt(eligible: Uint8Array | null | undefined, enabled: boolean, paused: boolean) {
  const frozen = useRef(paused);
  useEffect(() => { frozen.current = paused; }, [paused]);
  const [tiles, setTiles] = useState<DemoTile[]>(empty);
  useEffect(() => {
    if (!eligible || !enabled) return;
    const sites = placeArtwork(eligible);
    if (sites.length < 2) return;
    const miniatureCount = sites.filter(({ format }) => format === "miniature").length;
    const visible = visibleDemoSites(sites);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cache = new Map<number, DemoTile>();
    function update() {
      if (cache.size && (document.hidden || frozen.current)) return;
      const seconds = Math.floor(Date.now() / 1000);
      const next: DemoTile[] = [];
      for (const [slot, site] of visible) {
        const { id, progress: phase, drawing } = site.format === "miniature"
          ? miniatureState(site.position, miniatureCount, seconds)
          : artistState(slot, sites.length - miniatureCount, seconds);
        // Brush experiments stop short of the last strokes until the next cycle.
        const progress = site.trial ? phase * (0.72 + (id % 5) * 0.05) : phase;
        let tile = cache.get(slot);
        if (!tile || tile.art.id !== id || tile.progress !== progress) {
          const art = tile?.art.id === id ? tile.art : rasterize(id, site);
          if (!art) continue;
          tile = renderTile(art, progress, drawing && !motion.matches);
          if (!tile) continue;
          cache.set(slot, tile);
        }
        next.push(tile);
      }
      setTiles(next);
    }
    let timer: number | undefined;
    function start() {
      window.clearInterval(timer);
      update();
      if (!motion.matches) timer = window.setInterval(update, 1000);
    }
    start();
    motion.addEventListener("change", start);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", start);
    };
  }, [eligible, enabled]);
  return enabled ? tiles : empty;
}
