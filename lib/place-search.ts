import { cellFromIndex, coordinateToCell, COLUMNS, EARTH_RADIUS_KM } from "@/lib/pixel-grid";

export type PlaceSearchResult = { id: number; label: string; lat: number; lon: number; population: number };

export function normalizePlaceName(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function nearbyPlacePixels({ lat, lon, population }: PlaceSearchResult) {
  const radians = Math.PI / 180;
  const radiusKm = Math.max(12, Math.min(35, Math.sqrt(population) / 28));
  const angle = radiusKm / EARTH_RADIUS_KM;
  const degrees = angle / radians;
  const firstRow = coordinateToCell(lat + degrees, lon).row;
  const lastRow = coordinateToCell(lat - degrees, lon).row;
  const center = coordinateToCell(lat, lon);
  const indices = new Set([center.row * COLUMNS + center.col]);
  const latitudeCos = Math.cos(lat * radians);
  const limit = Math.sin(angle / 2) ** 2;
  for (let row = firstRow; row <= lastRow; row++) {
    const cellLat = cellFromIndex(0, row).lat;
    const latitudeDistance = Math.sin((cellLat - lat) * radians / 2) ** 2;
    const longitudeScale = latitudeCos * Math.cos(cellLat * radians);
    for (let col = 0; col < COLUMNS; col++) {
      const cellLon = 360 * (col + 0.5) / COLUMNS - 180;
      const distance = latitudeDistance + longitudeScale * Math.sin((cellLon - lon) * radians / 2) ** 2;
      if (distance <= limit) indices.add(row * COLUMNS + col);
    }
  }
  return [...indices];
}
