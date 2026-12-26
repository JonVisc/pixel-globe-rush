import countries from "@/data/countries.json";
import places from "@/data/places.json";
import land from "@/public/land.json";
import type { Land } from "@/lib/land";
import { createLandCoverage } from "@/lib/paint-eligibility";
import { EARTH_RADIUS_KM, pixelIndex } from "@/lib/pixel-grid";
import type { PixelCell } from "@/lib/pixel-grid";
import type { PlaceInfo } from "@/lib/place-info";

type Ring = number[][];
type Polygon = Ring[];

function includesPoint(ring: Ring, lon: number, lat: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i];
    const [prevX, prevY] = ring[j];
    if ((y > lat) !== (prevY > lat) && lon < (prevX - x) * (lat - y) / (prevY - y) + x) {
      inside = !inside;
    }
  }
  return inside;
}

function contains(polygons: Polygon[], lon: number, lat: number) {
  return polygons.some(([outer, ...holes]) =>
    includesPoint(outer, lon, lat) && !holes.some((hole) => includesPoint(hole, lon, lat))
  );
}

let landCoverage: Uint8Array | undefined;

const radians = Math.PI / 180;
function distanceKm(lat: number, lon: number, place: { lat: number; lon: number }) {
  const h = Math.sin((lat - place.lat) * radians / 2) ** 2
    + Math.cos(lat * radians) * Math.cos(place.lat * radians) * Math.sin((lon - place.lon) * radians / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function localPlace({ col, row, lat, lon }: PixelCell): PlaceInfo {
  landCoverage ??= createLandCoverage(land as unknown as Land);
  if (!landCoverage[pixelIndex({ col, row })]) {
    return { lat, lon, displayName: "Water", surface: "water" };
  }

  const country = countries.find(({ polygons }) => contains(polygons, lon, lat))?.name;
  let nearby: string | undefined;
  let distance = 30;
  for (const place of places) {
    const next = distanceKm(lat, lon, place);
    if (next < distance) {
      distance = next;
      nearby = place.name;
    }
  }
  return { lat, lon, displayName: nearby ? `Near ${nearby}` : country || "Land", surface: "land", country, nearby };
}
