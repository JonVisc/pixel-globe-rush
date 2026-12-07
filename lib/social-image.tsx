import { ImageResponse } from "next/og";
import land from "@/public/land.json";
import { polygons } from "@/lib/land";
import type { Land } from "@/lib/land";
import { framePixelArea } from "@/lib/pixel-area";
import { COLUMNS, project, ROWS, WORLD_HEIGHT_KM, WORLD_WIDTH_KM } from "@/lib/pixel-grid";
import { purchasePreview } from "@/lib/purchase-preview";
import type { SharedPurchase } from "@/lib/purchase-share";
import { socialImageSize } from "@/lib/site-metadata";

const mapWidth = 590;
const mapHeight = 490;
const tiles = [-1, 0, 1];
const worldRatio = WORLD_WIDTH_KM / WORLD_HEIGHT_KM;
const landRings = polygons(land as unknown as Land).flatMap((polygon) => polygon.map((ring) =>
  ring.map(([lon, lat]) => [(lon + 180) / 360, lat] as const)));

function mapGraphic(purchase?: SharedPurchase) {
  const area = purchase ? framePixelArea(purchase.pixels.map(([index]) => index)).map : undefined;
  const spanX = area ? 1.4 * Math.max(0.035, area.width, area.height * mapWidth / (mapHeight * worldRatio)) : 1.08;
  const spanY = area ? spanX * mapHeight * worldRatio / mapWidth : 1.56;
  const left = (area?.x ?? 0.5) - spanX / 2;
  const top = (area?.y ?? 0.5) - spanY / 2;
  const sx = mapWidth / spanX;
  const sy = mapHeight / spanY;
  const x = (point: number) => (point - left) * sx;
  const y = (point: number) => (point - top) * sy;
  const projectLatitude = (lat: number) => area ? project(lat, 0).y : (90 - lat) / 180;
  const landPath = tiles.map((tile) => landRings.map((ring) =>
    ring.map(([lon, lat], i) => `${i === 0 ? "M" : "L"}${x(lon + tile).toFixed(1)} ${y(projectLatitude(lat)).toFixed(1)}`).join("") + "Z"
  ).join("")).join("");

  const cellWidth = Math.max(4, sx / COLUMNS);
  const cellHeight = Math.max(4, sy / ROWS);
  const pathsByColor = new Map<string, string>();
  const markers: { x: number; y: number }[] = [];
  for (const [index, color] of purchase?.pixels ?? []) {
    const centerX = (index % COLUMNS + 0.5) / COLUMNS;
    const centerY = (Math.floor(index / COLUMNS) + 0.5) / ROWS;
    const cellY = y(centerY) - cellHeight / 2;
    for (const tile of tiles) {
      const cellX = x(centerX + tile) - cellWidth / 2;
      if (cellX < -cellWidth || cellX > mapWidth || cellY < -cellHeight || cellY > mapHeight) continue;
      if (purchase?.pixels.length === 1 && cellWidth < 12 && cellHeight < 12) markers.push({ x: x(centerX + tile), y: y(centerY) });
      const path = `M${cellX.toFixed(1)} ${cellY.toFixed(1)}h${cellWidth.toFixed(1)}v${cellHeight.toFixed(1)}h${(-cellWidth).toFixed(1)}Z`;
      pathsByColor.set(color, (pathsByColor.get(color) ?? "") + path);
    }
  }

  return (
    <svg width={mapWidth} height={mapHeight} viewBox={`0 0 ${mapWidth} ${mapHeight}`} overflow="hidden">
      <rect width={mapWidth} height={mapHeight} fill="#0a2036" />
      <path d={landPath} fill="#23526b" fillRule="evenodd" />
      {[...pathsByColor].map(([color, path]) => <path key={color} d={path} fill={color} stroke="#ffdd85" strokeWidth="1.5" />)}
      {markers.map((marker) => <circle key={marker.x} cx={marker.x} cy={marker.y} r="13" fill="none" stroke="#ffdd85" strokeWidth="2" />)}
    </svg>
  );
}

export function socialImage(purchase?: SharedPurchase) {
  const preview = purchase && purchasePreview(purchase);
  const title = preview ? preview.title.replace(/ \| Pixel Globe Rush$/, "") : "Paint your part of the world";
  const description = preview?.summary ?? "An interactive globe, one pixel at a time.";
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", gap: 42, padding: 52, background: "#08111e", color: "#e9f2fc" }}>
      <div style={{ display: "flex", width: 462, flexDirection: "column", gap: 24 }}>
        <span style={{ fontSize: 22, color: "#81ccfa", letterSpacing: 3 }}>PIXEL GLOBE RUSH</span>
        <span style={{ fontSize: 52, fontWeight: 800, lineHeight: 1.08, overflowWrap: "break-word" }}>{title}</span>
        <span style={{ fontSize: 24, lineHeight: 1.4, color: "#a1b3c6" }}>{description}</span>
      </div>
      <div style={{ display: "flex", border: "2px solid #365b72", borderRadius: 20, overflow: "hidden" }}>{mapGraphic(purchase)}</div>
    </div>,
    { ...socialImageSize, headers: { "Cache-Control": purchase ? "no-store" : "public, max-age=3600" } }
  );
}
