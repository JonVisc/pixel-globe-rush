import { clamp } from "@/lib/math";
import { coordinateToCell, COLUMNS, EARTH_RADIUS_KM, latitudeAtRow, longitudeAtColumn, pixelIndex } from "@/lib/pixel-grid";

export type PlaceSearchResult = { id: number; label: string; lat: number; lon: number; population: number };

export function normalizePlaceName(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function nearbyPlacePixels({ lat, lon, population }: PlaceSearchResult) {
  const radians = Math.PI / 180;
  const radiusKm = clamp(Math.sqrt(population) / 28, 12, 35);
  const angle = radiusKm / EARTH_RADIUS_KM;
  const degrees = angle / radians;
  const firstRow = coordinateToCell(lat + degrees, lon).row;
  const lastRow = coordinateToCell(lat - degrees, lon).row;
  const center = coordinateToCell(lat, lon);
  const indices = new Set([pixelIndex(center)]);
  const latitudeCos = Math.cos(lat * radians);
  const limit = Math.sin(angle / 2) ** 2;
  for (let row = firstRow; row <= lastRow; row++) {
    const cellLat = latitudeAtRow(row + 0.5);
    const latitudeDistance = Math.sin((cellLat - lat) * radians / 2) ** 2;
    const longitudeScale = latitudeCos * Math.cos(cellLat * radians);
    for (let col = 0; col < COLUMNS; col++) {
      const cellLon = longitudeAtColumn(col + 0.5);
      const distance = latitudeDistance + longitudeScale * Math.sin((cellLon - lon) * radians / 2) ** 2;
      if (distance <= limit) indices.add(pixelIndex({ col, row }));
    }
  }
  return [...indices];
}
