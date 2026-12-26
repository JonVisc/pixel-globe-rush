import type { Format } from "@/lib/artwork/neighborhood";
import { COLUMNS, coordinateToCell, ROWS } from "@/lib/pixel-grid";

// Latitude, longitude, preferred width and plot type, and optional local lettering or brush experiment.
const locations: [number, number, number, Format, string?][] = [
  [-12, -57, 101, "illustration"],
  [62, -150, 54, "sketch"], [59, -125, 83, "illustration"], [55, -104, 153, "sign"], [51, -76, 67, "note"],
  [41, -105, 90, "patch"], [40, -122, 70, "sign", "swatches"], [36, -84, 61, "sketch"], [24, -104, 44, "illustration"],
  [9, -75, 48, "sign"], [-5, -66, 76, "sketch"], [-18, -66, 41, "note"], [-9, -43, 87, "patch", "teste"],
  [-25, -57, 90, "sign"], [-38, -67, 54, "illustration"], [-48, -70, 27, "sketch"],
  [40, -3, 30, "sign"], [47, 2, 44, "sketch"], [52, 14, 58, "patch", "loops"], [63, 17, 40, "note"],
  [49, 33, 109, "sign"], [57, 42, 83, "illustration"], [39, 34, 42, "sketch", "deneme"], [64, -43, 60, "illustration"],
  [31, 17, 100, "sign"], [18, -10, 52, "note"], [14, 4, 85, "patch"], [24, 28, 98, "illustration"],
  [-18, 34, 40, "sketch", "olá"], [2, 23, 110, "sign"], [-12, 17, 67, "illustration"], [-6, 36, 42, "note"],
  [-20, 27, 84, "patch"], [-30, 24, 65, "sign"], [1, 12, 44, "sketch", "essai"], [13, 19, 58, "note"],
  [25, 46, 80, "illustration"], [32, 56, 80, "sign"], [47, 64, 107, "patch"], [26, 78, 99, "sign"],
  [16, 77, 40, "sketch", "హాయ్"], [36, 89, 110, "note"], [32, 110, 87, "illustration"], [34, 119, 55, "sketch", "你好"],
  [17, 102, 61, "sign"], [55, 84, 132, "sign"], [61, 65, 74, "sketch", "тест"], [61, 108, 100, "patch"],
  [54, 128, 75, "illustration"], [64, 143, 105, "sign"], [65, 166, 41, "note"], [0, 114, 42, "illustration"],
  [-24, 121, 87, "patch", "face"], [-20, 135, 48, "sketch"], [-27, 145, 80, "sign"], [-6, 142, 48, "note"],
  [-80, -111, 75, "sign"], [-81, -38, 59, "sketch"], [-79, 27, 68, "illustration"], [-78, 87, 62, "note"], [-77, 131, 64, "sign"]
];

const miniatureLocations: [number, number, number, "miniature", string?][] = [
  [35, -78, 35, "miniature", "loops"],
  [29.68, -105.00, 32, "miniature"],
  [64.85, -114.33, 66, "miniature"],
  [64.85, -95.90, 49, "miniature", "face"],
  [64.33, -135.51, 71, "miniature"],
  [43.07, -76.15, 45, "miniature"],
  [56.94, -73.08, 58, "miniature", "salut"],
  [64.85, -143.08, 36, "miniature"],
  [-19.18, -45.75, 58, "miniature"],
  [-0.16, -55.63, 71, "miniature", "swatches"],
  [-28.80, -66.93, 53, "miniature"],
  [-13.12, -71.32, 45, "miniature"],
  [-31, -54, 36, "miniature", "tchê!"],
  [64.85, 29.08, 71, "miniature"],
  [43.53, 24.03, 45, "miniature"],
  [40, -7.8, 16, "miniature"],
  [60.10, 53.98, 71, "miniature"],
  [61.22, 10.20, 36, "miniature"],
  [14, -16, 46, "miniature", "Dakar"],
  [10.21, -6.58, 66, "miniature"],
  [14.02, 26.77, 49, "miniature"],
  [-6.88, 27.65, 66, "miniature", "mbote"],
  [-13.01, 36.54, 53, "miniature"],
  [-21.99, 17.67, 49, "miniature"],
  [21, 87, 44, "miniature", "হাই"],
  [45.37, 86.02, 71, "miniature"],
  [26.94, 98.86, 71, "miniature"],
  [-34, 150, 55, "miniature"],
  [64.85, 96.34, 71, "miniature"],
  [64.85, 119.71, 71, "miniature"],
  [66.17, 155.04, 71, "miniature", "loops"],
  [54.98, 118.83, 58, "miniature"],
  [-27.81, 134.96, 58, "miniature"],
  [-17.79, 127.17, 40, "miniature"],
  [-21.05, 142.86, 53, "miniature"],
  [-77.95, 60.02, 71, "miniature"],
];

export type Site = { left: number; top: number; width: number; height: number; format: Format | "miniature"; position: number; trial?: string };

export function placeArtwork(eligible: Uint8Array): Site[] {
  const sites: Site[] = [];
  function fits({ left, top, width, height }: Site) {
    if (left < 0 || top < 0 || left + width > COLUMNS || top + height > ROWS) return false;
    if (sites.some((site) => left < site.left + site.width + 5 && left + width + 5 > site.left &&
      top < site.top + site.height + 5 && top + height + 5 > site.top)) return false;
    for (let y = top; y < top + height; y++) {
      const start = y * COLUMNS + left;
      if (eligible.subarray(start, start + width).includes(0)) return false;
    }
    return true;
  }

  const counts: Record<Site["format"], number> = { miniature: 0, illustration: 0, sign: 0, patch: 0, note: 0, sketch: 0 };
  for (const [lat, lon, size, format, trial] of [...locations, ...miniatureLocations]) {
    const position = counts[format]++;
    const { col, row } = coordinateToCell(lat, lon);
    // Compensate for the equal-area projection as latitudes approach the poles.
    const aspect = format === "sign" ? [0.42, 0.6, 0.32, 0.52][position % 4] : format === "note" ? 0.48 : 1;
    const ratio = Math.max(0.28, Math.cos(lat * Math.PI / 180)) * aspect;
    let placed = false;
    for (let width = Math.round(size * 1.15); width >= 16 && !placed; width -= 5) {
      const height = Math.max(12, Math.round(width * ratio));
      for (const [dx, dy] of [[0, 0], [0, -10], [0, 10], [-12, 0], [12, 0], [0, -20], [0, 20], [22, 0], [-22, 0]]) {
        const site = { format, position, trial, left: col + dx - Math.floor(width / 2), top: row + dy - Math.floor(height / 2), width, height };
        if (!fits(site)) continue;
        sites.push(site);
        placed = true;
        break;
      }
    }
  }
  return sites;
}

// Keep the original schedule slots so thinning the map preserves artwork IDs
// and leaves at least one artist drawing throughout the regular cycle.
const featuredSlots = new Set([
  0, 3, 6, 9, 12, 15, 18, 22, 24, 28, 30, 34, 37, 40, 43, 46, 49, 52, 55, 56,
]);

export function visibleDemoSites(sites: Site[]) {
  return Array.from(sites.entries()).filter(([slot, site]) =>
    site.format === "miniature" ? site.position % 3 === 0 : featuredSlots.has(slot)
  );
}
