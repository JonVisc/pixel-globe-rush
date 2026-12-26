import { CELL_COUNT, COLUMNS, ROWS } from "@/lib/pixel-grid";

export const PIXELS_PER_BAND = COLUMNS * 48;
export const PIXEL_BAND_COUNT = Math.ceil(CELL_COUNT / PIXELS_PER_BAND);
export const PIXEL_FEED_RECORD_BYTES = 7;
export const PIXEL_OVERVIEW_SCALE = 16;
export const PIXEL_OVERVIEW_COLUMNS = Math.ceil(COLUMNS / PIXEL_OVERVIEW_SCALE);
export const PIXEL_OVERVIEW_ROWS = Math.ceil(ROWS / PIXEL_OVERVIEW_SCALE);

export type PixelBandVersion = { band: number; version: string };
export type PixelInventory = { purchased: number; remaining: number };
export type PixelManifest = { bands: PixelBandVersion[]; inventory?: PixelInventory; overview?: string };
type LoadedBand = PixelBandVersion & { bytes: ArrayBuffer };

async function fetchPixelFeed(previous: LoadedBand[], signal?: AbortSignal, onOverview?: (overview: Uint8Array) => void,
  onInventory?: (inventory: PixelInventory) => void) {
  const response = await fetch("/api/pixels/feed", { signal });
  if (!response.ok) throw new Error("The pixel feed is unavailable.");
  const { bands: versions, overview, inventory } = await response.json() as PixelManifest;
  if (inventory) onInventory?.(inventory);
  if (overview && onOverview) onOverview(Uint8Array.from(atob(overview), (char) => char.charCodeAt(0)));
  const known = new Map(previous.map((entry) => [entry.band, entry]));
  if (versions.length === previous.length && versions.every((entry) => known.get(entry.band)?.version === entry.version)) {
    return { bands: previous, unchanged: true } as const;
  }

  const bands: LoadedBand[] = [];
  for (let start = 0; start < versions.length; start += 6) {
    const chunk = await Promise.all(versions.slice(start, start + 6).map(async (entry) => {
      const cached = known.get(entry.band);
      if (cached?.version === entry.version) return cached;
      const part = await fetch(`/api/pixels/feed?band=${entry.band}&v=${entry.version}`, { signal });
      if (part.status === 409) return null;
      if (!part.ok) throw new Error("A pixel feed band is unavailable.");
      const bytes = await part.arrayBuffer();
      if (bytes.byteLength % PIXEL_FEED_RECORD_BYTES !== 0) throw new Error("A pixel feed band is incomplete.");
      return { ...entry, bytes };
    }));
    for (const entry of chunk) {
      if (!entry) return null;
      bands.push(entry);
    }
  }

  const pixels = new Map<number, string>();
  const colors = new Map<number, string>();
  for (const { bytes } of bands) {
    const records = new DataView(bytes);
    for (let offset = 0; offset < records.byteLength; offset += PIXEL_FEED_RECORD_BYTES) {
      const index = records.getUint32(offset, true);
      const rgb = records.getUint16(offset + 4) * 256 + records.getUint8(offset + 6);
      let color = colors.get(rgb);
      if (!color) {
        color = `#${rgb.toString(16).padStart(6, "0")}`;
        colors.set(rgb, color);
      }
      pixels.set(index, color);
    }
  }
  return { bands, pixels, unchanged: false } as const;
}

export async function loadPixelFeed(previous: LoadedBand[], signal?: AbortSignal, onOverview?: (overview: Uint8Array) => void,
  onInventory?: (inventory: PixelInventory) => void) {
  const result = await fetchPixelFeed(previous, signal, onOverview, onInventory) ??
    await fetchPixelFeed(previous, signal, onOverview, onInventory);
  if (!result) throw new Error("The pixel feed changed while it was loading.");
  return result;
}
