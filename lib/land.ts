type Position = [lon: number, lat: number];
type Polygon = Position[][];
type Land = {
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

export function drawLand(
  context: CanvasRenderingContext2D,
  land: Land,
  width: number,
  height: number,
  projectY: (lat: number) => number
) {
  for (const { geometry } of land.features) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      context.beginPath();
      for (const ring of polygon) {
        const [[firstLon, firstLat]] = ring;
        context.moveTo((firstLon + 180) / 360 * width, projectY(firstLat) * height);
        for (let i = 1; i < ring.length; i++) {
          const [lon, lat] = ring[i];
          const [previousLon, previousLat] = ring[i - 1];
          // Subdivide in geographic coordinates so projection curves follow long segments.
          const segments = Math.max(1, Math.ceil(Math.abs(lat - previousLat) / 2));
          for (let segment = 1; segment <= segments; segment++) {
            const fraction = segment / segments;
            const x = (previousLon + (lon - previousLon) * fraction + 180) / 360;
            const y = projectY(previousLat + (lat - previousLat) * fraction);
            context.lineTo(x * width, y * height);
          }
        }
        context.closePath();
      }
      context.fill("evenodd");
      context.stroke();
    }
  }
}
