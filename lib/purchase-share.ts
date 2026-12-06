import { cellFromIndex, COLUMNS, ROWS, wrapUnit } from "@/lib/pixel-grid";
import type { PixelEntry } from "@/lib/drawing";
import type { PixelContent } from "@/lib/pixel-content";

export type SharedPurchase = { pixels: PixelEntry[]; content: PixelContent | null };

const CODE = /^[A-Za-z0-9_-]{21}[AQgw]$/;
const RADIANS = Math.PI / 180;
export const MAX_SHARED_GLOBE_ANGLE = 80 * RADIANS;

export function purchaseShareCode(id: string) {
  const hex = id.replaceAll("-", "");
  const bytes = hex.match(/../g) ?? [];
  return btoa(String.fromCharCode(...bytes.map((byte) => parseInt(byte, 16))))
    .replaceAll("+", "-").replaceAll("/", "_").slice(0, 22);
}

export function purchaseIdFromShareCode(code: string) {
  if (!CODE.test(code)) return null;
  const hex = Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/")),
    (byte) => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type PurchaseFrame = ReturnType<typeof purchaseFrame>;

export function purchaseFrame(indices: number[]) {
  const cells = indices.map((index) => cellFromIndex(index % COLUMNS, Math.floor(index / COLUMNS)));
  const columns = [...new Set(cells.map(({ col }) => col))].sort((a, b) => a - b);
  let start = columns[0];
  let gap = 0;
  for (let i = 0; i < columns.length; i++) {
    const next = columns[i + 1] ?? columns[0] + COLUMNS;
    if (next - columns[i] > gap) {
      start = next % COLUMNS;
      gap = next - columns[i];
    }
  }
  const width = (COLUMNS - gap + 1) / COLUMNS;
  const x = wrapUnit(start / COLUMNS + width / 2);
  const rows = cells.map(({ row }) => row);
  const top = Math.min(...rows) / ROWS;
  const bottom = (Math.max(...rows) + 1) / ROWS;
  const y = (top + bottom) / 2;

  const directions = cells.map(({ lat, lon }) => {
    const phi = lat * RADIANS;
    const lambda = lon * RADIANS;
    return { x: Math.cos(phi) * Math.cos(lambda), y: Math.cos(phi) * Math.sin(lambda), z: Math.sin(phi) };
  });
  const mean = directions.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y, z: sum.z + point.z }),
    { x: 0, y: 0, z: 0 });
  function sphereFrame(lat: number, lng: number) {
    const phi = lat * RADIANS;
    const lambda = lng * RADIANS;
    const cx = Math.cos(phi) * Math.cos(lambda);
    const cy = Math.cos(phi) * Math.sin(lambda);
    const cz = Math.sin(phi);
    const minDot = Math.min(...directions.map((point) => cx * point.x + cy * point.y + cz * point.z));
    const angle = Math.acos(Math.max(-1, Math.min(1, minDot)));
    // Include cell edges, including the wider latitude span of polar rows.
    const padding = Math.max(...cells.map(({ row, lat }) => {
      const north = Math.asin(1 - 2 * row / ROWS);
      const south = Math.asin(1 - 2 * (row + 1) / ROWS);
      return Math.max(north - lat * RADIANS, lat * RADIANS - south) + Math.PI / COLUMNS;
    }));
    return { lat, lng, angle: angle + padding };
  }
  const wrapped = sphereFrame(Math.asin(1 - 2 * y) / RADIANS, x * 360 - 180);
  const average = Math.hypot(mean.x, mean.y, mean.z) < 1e-8 ? wrapped : sphereFrame(
    Math.atan2(mean.z, Math.hypot(mean.x, mean.y)) / RADIANS, Math.atan2(mean.y, mean.x) / RADIANS);
  return { map: { x, y, width, height: bottom - top }, globe: average.angle <= wrapped.angle ? average : wrapped };
}

export function purchaseGlobeAltitude({ lat, angle }: PurchaseFrame["globe"], aspect: number, overview: number) {
  const minAltitude = 0.025 * Math.max(0.15, Math.cos(lat * RADIANS));
  if (angle > MAX_SHARED_GLOBE_ANGLE) return overview;
  // A point at this angle must fit the camera frustum and be in front of the horizon.
  const halfFrustum = Math.tan(25 * RADIANS) * 0.76 * Math.min(1, aspect);
  const distance = Math.max(1.02 / Math.cos(angle), Math.cos(angle) + Math.sin(angle) / halfFrustum);
  return Math.max(minAltitude, distance - 1);
}
