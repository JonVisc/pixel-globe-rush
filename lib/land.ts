type Position = [lon: number, lat: number];
type Polygon = Position[][];
export type Land = {
  features: {
    geometry:
      | { type: "Polygon"; coordinates: Polygon }
      | { type: "MultiPolygon"; coordinates: Polygon[] };
  }[];
};

let landRequest: Promise<Land> | undefined;

export function loadLand() {
  landRequest ??= fetch("/land.json").then((response) => {
    if (!response.ok) throw new Error("Land data is unavailable.");
    return response.json() as Promise<Land>;
  }).catch((error) => {
    landRequest = undefined;
    throw error;
  });
  return landRequest;
}

function tracePolygon(path: CanvasPath, polygon: Polygon, width: number, height: number, projectY: (lat: number) => number) {
  for (const ring of polygon) {
    const [[firstLon, firstLat]] = ring;
    path.moveTo((firstLon + 180) / 360 * width, projectY(firstLat) * height);
    for (let i = 1; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const [previousLon, previousLat] = ring[i - 1];
      // Subdivide in geographic coordinates so projection curves follow long segments.
      const segments = Math.max(1, Math.ceil(Math.abs(lat - previousLat) / 2));
      for (let segment = 1; segment <= segments; segment++) {
        const fraction = segment / segments;
        const x = (previousLon + (lon - previousLon) * fraction + 180) / 360;
        const y = projectY(previousLat + (lat - previousLat) * fraction);
        path.lineTo(x * width, y * height);
      }
    }
    path.closePath();
  }
}

export function polygons(land: Land) {
  return land.features.flatMap(({ geometry }) => geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates);
}

export function createLandMask(land: Land, projectY: (lat: number) => number) {
  const mask = new Path2D();
  for (const polygon of polygons(land)) tracePolygon(mask, polygon, 1, 1, projectY);
  return mask;
}

export function drawLand(
  context: CanvasRenderingContext2D,
  land: Land,
  width: number,
  height: number,
  projectY: (lat: number) => number
) {
  for (const polygon of polygons(land)) {
    context.beginPath();
    tracePolygon(context, polygon, width, height, projectY);
    context.fill("evenodd");
    context.stroke();
  }
}
