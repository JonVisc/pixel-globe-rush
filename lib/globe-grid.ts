import { createCanvasContext } from "@/lib/canvas";
import { clampUnit } from "@/lib/math";
import { CanvasTexture, DataTexture, LinearFilter, MeshPhongMaterial, RGFormat, SRGBColorSpace } from "three";
import { drawLand } from "@/lib/land";
import type { loadLand } from "@/lib/land";
import { pixelRgb, WATER_TINT } from "@/lib/pixel-paint";
import type { DemoTile } from "@/lib/simulation/use-demo-art";
import type { PaintedPixels } from "@/lib/pixel-paint";
import { CELL_COUNT, COLUMNS, ROWS, wrapUnit } from "@/lib/pixel-grid";
import { CONTENT_GROUP_COLOR, OWNER_GROUP_COLOR, SEARCH_AREA_COLOR } from "@/lib/pixel-content";
import type { PixelHighlights } from "@/lib/pixel-content";
import { PIXEL_OVERVIEW_COLUMNS, PIXEL_OVERVIEW_ROWS, PIXEL_OVERVIEW_SCALE } from "@/lib/pixel-feed";
import { isAtlanticAccent } from "@/lib/atlantic-wordmark";
import { PIXEL_EDGE } from "@/lib/pixel-outline";

type Direction = { x: number; y: number; z: number };
type Land = Awaited<ReturnType<typeof loadLand>>;
const PAINT_TEXTURE_WIDTH = 2048;
const OTHER_OWNER_FLAG = 16;
const MATCHING_CONTENT_FLAG = 32;
const PAINT_TEXTURE_HEIGHT = Math.ceil(CELL_COUNT / PAINT_TEXTURE_WIDTH);
const MAX_PAINT_UPDATE_RANGES = 4096;
const DEMO_ALPHA = 192;

function coastlineTexture(width: number, height: number) {
  const context = createCanvasContext(width, height);
  if (!context) throw new Error("Coastline canvas is unavailable.");
  const texture = new CanvasTexture(context.canvas);
  texture.colorSpace = SRGBColorSpace;
  return { context, texture };
}

function paintCoastlines(context: CanvasRenderingContext2D, land: Land, x: number, y: number, width: number, height: number) {
  const { width: pixelsWide, height: pixelsHigh } = context.canvas;
  context.resetTransform();
  context.fillStyle = "#092543";
  context.fillRect(0, 0, pixelsWide, pixelsHigh);
  context.fillStyle = "#285d78";
  context.strokeStyle = "#5fa6bf";
  context.lineWidth = 1;

  const worldWidth = pixelsWide / width;
  const worldHeight = pixelsHigh / height;
  for (const offset of [-1, 0, 1]) {
    if (offset >= x + width || offset + 1 <= x) continue;
    context.setTransform(1, 0, 0, 1, (offset - x) * worldWidth, -y * worldHeight);
    drawLand(context, land, worldWidth, worldHeight, (lat) => (90 - lat) / 180);
  }
}

export function createGlobeSurface(land: Land) {
  const overview = coastlineTexture(2048, 1024);
  paintCoastlines(overview.context, land, 0, 0, 1, 1);
  const detail = coastlineTexture(1536, 1536);
  detail.texture.flipY = false;
  detail.texture.generateMipmaps = false;
  detail.texture.minFilter = LinearFilter;
  const material = new MeshPhongMaterial({ map: overview.texture });
  const paintBytes = new Uint8Array(PAINT_TEXTURE_WIDTH * PAINT_TEXTURE_HEIGHT * 4);
  const paintMap = new DataTexture(paintBytes, PAINT_TEXTURE_WIDTH, PAINT_TEXTURE_HEIGHT);
  paintMap.needsUpdate = true;
  let fullPaintUpload = true;
  paintMap.onUpdate = () => { fullPaintUpload = false; };
  const hasPaint = { value: false };
  const overviewPaintBytes = new Uint8Array(PIXEL_OVERVIEW_COLUMNS * PIXEL_OVERVIEW_ROWS * 4);
  const overviewPaintMap = new DataTexture(overviewPaintBytes, PIXEL_OVERVIEW_COLUMNS, PIXEL_OVERVIEW_ROWS);
  const hasPaintOverview = { value: false };
  const highlightBytes = new Uint8Array(PAINT_TEXTURE_WIDTH * PAINT_TEXTURE_HEIGHT * 2);
  const highlightMap = new DataTexture(highlightBytes, PAINT_TEXTURE_WIDTH, PAINT_TEXTURE_HEIGHT, RGFormat);
  const hasGroups = { value: false };
  const hasPurchaseOutline = { value: false };
  let lastPaint: PaintedPixels = new Map();
  let lastDemos: DemoTile[] = [];
  const selectedCell = { value: { x: -1, y: -1 } };
  const selectedDirection = { value: { x: 0, y: 0, z: 0 } };
  const coastBounds = { value: { x: 0, y: 0, z: 1, w: 1 } };
  const coastDetail = { value: 0 };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.paintMap = { value: paintMap };
    shader.uniforms.hasPaint = hasPaint;
    shader.uniforms.overviewPaintMap = { value: overviewPaintMap };
    shader.uniforms.hasPaintOverview = hasPaintOverview;
    shader.uniforms.highlightMap = { value: highlightMap };
    shader.uniforms.hasGroups = hasGroups;
    shader.uniforms.hasPurchaseOutline = hasPurchaseOutline;
    shader.uniforms.selectedCell = selectedCell;
    shader.uniforms.selectedDirection = selectedDirection;
    shader.uniforms.coastMap = { value: detail.texture };
    shader.uniforms.coastBounds = coastBounds;
    shader.uniforms.coastDetail = coastDetail;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 gridPosition;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        gridPosition = (modelMatrix * vec4(position, 1.0)).xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 gridPosition;
        uniform sampler2D paintMap;
        uniform bool hasPaint;
        uniform sampler2D overviewPaintMap;
        uniform bool hasPaintOverview;
        uniform sampler2D highlightMap;
        uniform bool hasGroups;
        uniform bool hasPurchaseOutline;
        uniform vec2 selectedCell;
        uniform vec3 selectedDirection;
        uniform sampler2D coastMap;
        uniform vec4 coastBounds;
        uniform float coastDetail;

        float gridLines(vec2 cell, vec2 pixel, float stepSize) {
          vec2 edge = abs(fract(cell / stepSize - 0.5) - 0.5) * stepSize / pixel;
          vec2 visible = 1.0 - smoothstep(vec2(stepSize / 8.0), vec2(stepSize / 3.0), pixel);
          vec2 line = (1.0 - smoothstep(vec2(0.15), vec2(1.0), edge)) * visible;
          return max(line.x, line.y);
        }

        float outlineWeight(int edges, vec2 nearEdge, vec2 farEdge) {
          float distanceToEdge = min(
            min((edges & ${PIXEL_EDGE.west}) != 0 ? nearEdge.x : 4.0, (edges & ${PIXEL_EDGE.east}) != 0 ? farEdge.x : 4.0),
            min((edges & ${PIXEL_EDGE.north}) != 0 ? nearEdge.y : 4.0, (edges & ${PIXEL_EDGE.south}) != 0 ? farEdge.y : 4.0)
          );
          return 1.0 - smoothstep(1.5, 2.5, distanceToEdge);
        }`)
      .replace("#include <map_fragment>", `
        #include <map_fragment>
        // Match the shared equal-area projection on the sphere's surface.
        vec3 direction = normalize(gridPosition);
        float longitude = atan(direction.x, direction.z);
        float worldX = fract(longitude / (2.0 * PI) + 0.5);
        float worldY = acos(clamp(direction.y, -1.0, 1.0)) / PI;
        vec2 coastUV = vec2(fract(worldX - coastBounds.x), worldY - coastBounds.y) / coastBounds.zw;
        vec2 coastEdge = min(coastUV, 1.0 - coastUV);
        float detailBlend = coastDetail * smoothstep(0.0, 0.12, min(coastEdge.x, coastEdge.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(coastMap, coastUV).rgb, detailBlend);`)
      .replace("#include <opaque_fragment>", `
        vec2 cell = vec2(
          worldX * ${COLUMNS}.0,
          clamp((1.0 - direction.y) * 0.5 * ${ROWS}.0, 0.0, ${ROWS}.0 - 0.0001)
        );
        ivec2 index = ivec2(floor(cell));
        int pixelIndex = index.y * ${COLUMNS} + index.x;
        ivec2 texel = ivec2(pixelIndex % ${PAINT_TEXTURE_WIDTH}, pixelIndex / ${PAINT_TEXTURE_WIDTH});
        bool demoArt = false;
        if (hasPaint || hasPaintOverview) {
          vec4 paintColor = hasPaint ? texelFetch(paintMap, texel, 0) : vec4(0.0);
          if (hasPaintOverview && paintColor.a == 0.0) {
            paintColor = texelFetch(overviewPaintMap, index / ${PIXEL_OVERVIEW_SCALE}, 0);
          }
          if (paintColor.a > 0.0) {
            // The coast textures encode water at #09 and land at #28 in the red channel.
            // The sampler returns linear light, including its antialiased coastline.
            // Reserve a lower alpha byte for the Atlantic logo's untinted orange accents.
            demoArt = abs(paintColor.a * 255.0 - ${DEMO_ALPHA}.0) < 0.5;
            float landCoverage = paintColor.a < 0.6 ? 1.0 : smoothstep(0.00273, 0.02122, diffuseColor.r);
            vec3 underwater = mix(paintColor.rgb, vec3(${WATER_TINT.join(".0, ")}.0) / 255.0, 0.5);
            outgoingLight = sRGBTransferEOTF(vec4(mix(underwater, paintColor.rgb, landCoverage), 1.0)).rgb;
          }
        }
        // Measure longitude on the branch that is continuous across this fragment.
        float primeMeridianWidth = fwidth(longitude);
        float antimeridianWidth = fwidth(atan(-direction.x, -direction.z));
        vec2 pixel = max(vec2(
          (direction.z >= 0.0 ? primeMeridianWidth : antimeridianWidth) * ${COLUMNS}.0 / (2.0 * PI),
          fwidth(direction.y) * 0.5 * ${ROWS}.0
        ), vec2(0.00001));

        float grid = max(gridLines(cell, pixel, 64.0) * 0.22, gridLines(cell, pixel, 8.0) * 0.28);
        grid = max(grid, gridLines(cell, pixel, 1.0) * 0.48);
        if (demoArt) grid *= 1.0 - smoothstep(0.12, 0.55, max(pixel.x, pixel.y));
        outgoingLight = mix(outgoingLight, vec3(0.36, 0.67, 0.79), grid);

        float angularPixel = max(length(dFdx(direction)), length(dFdy(direction)));
        float distanceToSelection = distance(direction, selectedDirection) / max(angularPixel, 0.00001);
        float marker = 1.0 - smoothstep(3.5, 4.5, distanceToSelection);
        float cellDetail = 1.0 - smoothstep(0.075, 0.2, max(pixel.x, pixel.y));
        vec2 edge = min(fract(cell), 1.0 - fract(cell)) / pixel;
        float border = 1.0 - smoothstep(0.0, 1.25, min(edge.x, edge.y));
        int group = 0;
        if (hasGroups) {
          ivec2 flags = ivec2(round(texelFetch(highlightMap, texel, 0).rg * 255.0));
          group = flags.r >> 4;
          vec3 contentColor = vec3(${pixelRgb(CONTENT_GROUP_COLOR).join(".0, ")}.0) / 255.0;
          if (group > 0 && !(hasPurchaseOutline && group == 2)) {
            vec3 groupColor = group == 2 ? contentColor : vec3(${pixelRgb(OWNER_GROUP_COLOR).join(".0, ")}.0) / 255.0;
            outgoingLight = mix(outgoingLight, sRGBTransferEOTF(vec4(groupColor, 1.0)).rgb, mix(0.07, 0.82, border));
          }
          int searchEdges = flags.r & 15;
          if (flags.g != 0 || searchEdges != 0) {
            vec2 withinCell = fract(cell);
            vec2 nearEdge = withinCell / pixel;
            vec2 farEdge = (1.0 - withinCell) / pixel;
            outgoingLight = mix(outgoingLight, sRGBTransferEOTF(vec4(contentColor, 1.0)).rgb, outlineWeight(flags.g, nearEdge, farEdge));
            vec3 searchColor = vec3(${pixelRgb(SEARCH_AREA_COLOR).join(".0, ")}.0) / 255.0;
            outgoingLight = mix(outgoingLight, sRGBTransferEOTF(vec4(searchColor, 1.0)).rgb, outlineWeight(searchEdges, nearEdge, farEdge));
          }
        }
        float highlight = all(equal(floor(cell), selectedCell)) ? mix(group > 0 ? 0.0 : 0.26, 0.95, border) : 0.0;
        outgoingLight = mix(outgoingLight, vec3(1.0, 0.77, 0.31), mix(marker, highlight, cellDetail));
        #include <opaque_fragment>`);
  };
  return {
    material,
    paintOverview(pixels?: Uint8Array) {
      hasPaintOverview.value = pixels?.length === overviewPaintBytes.length;
      if (pixels && hasPaintOverview.value) {
        overviewPaintBytes.set(pixels);
        overviewPaintMap.needsUpdate = true;
      }
    },
    paint(pixels: PaintedPixels, demos: DemoTile[]) {
      if (lastPaint === pixels && lastDemos === demos) return;
      let changes = 0;
      function markDirty(offset: number) {
        changes++;
        if (fullPaintUpload) return;
        paintMap.addUpdateRange(offset, 4);
        if (paintMap.updateRanges.length >= MAX_PAINT_UPDATE_RANGES) {
          fullPaintUpload = true;
          paintMap.clearUpdateRanges();
        }
      }
      function write(index: number, color?: string, alpha = 0) {
        const offset = index * 4;
        const rgb = color ? Number.parseInt(color.slice(1), 16) : 0;
        if (paintBytes[offset] === rgb >> 16 && paintBytes[offset + 1] === (rgb >> 8 & 255) &&
          paintBytes[offset + 2] === (rgb & 255) && paintBytes[offset + 3] === alpha) return;
        paintBytes[offset] = rgb >> 16;
        paintBytes[offset + 1] = rgb >> 8;
        paintBytes[offset + 2] = rgb;
        paintBytes[offset + 3] = alpha;
        markDirty(offset);
      }
      if (pixels !== lastPaint) {
        for (const [index, color] of pixels) {
          if (lastPaint.get(index) !== color) write(index, color, isAtlanticAccent(index, color) ? 128 : 255);
        }
        for (const index of lastPaint.keys()) if (!pixels.has(index)) write(index);
      }
      // A simulation tick only touches changed tiles, even on a million-pixel globe.
      for (let i = 0; i < Math.max(demos.length, lastDemos.length); i++) {
        const previous = lastDemos[i];
        const next = demos[i];
        if (previous === next && pixels === lastPaint) continue;
        if (previous && previous !== next) {
          for (const index of previous.pixels.keys()) {
            if (!next?.pixels.has(index) && !pixels.has(index)) write(index);
          }
        }
        if (next) {
          for (const [index, color] of next.pixels) if (!pixels.has(index)) write(index, color, DEMO_ALPHA);
        }
      }
      // Large snapshots cost less as one texture upload than thousands of range uploads.
      if (changes) paintMap.needsUpdate = true;
      lastPaint = pixels;
      lastDemos = demos;
      hasPaint.value = pixels.size > 0 || demos.length > 0;
    },
    highlight(groups?: PixelHighlights) {
      hasPurchaseOutline.value = Boolean(groups?.purchaseOutline);
      hasGroups.value = Boolean(groups?.matching.length || groups?.other.length || groups?.search?.size || groups?.purchaseOutline?.size);
      if (!groups) return;
      highlightBytes.fill(0);
      // Red stores the search edges and ownership flags. Green stores shared-purchase edges.
      for (const [index, edges] of groups.search ?? []) highlightBytes[index * 2] = edges;
      for (const index of groups.other) highlightBytes[index * 2] |= OTHER_OWNER_FLAG;
      for (const index of groups.matching) highlightBytes[index * 2] = (highlightBytes[index * 2] & 15) | MATCHING_CONTENT_FLAG;
      for (const [index, edges] of groups.purchaseOutline ?? []) highlightBytes[index * 2 + 1] = edges;
      highlightMap.needsUpdate = true;
    },
    select(col: number, row: number, direction: Direction) {
      selectedCell.value = { x: col, y: row };
      selectedDirection.value = direction;
    },
    updateCoastlines(lat: number, lng: number, altitude: number, aspect: number) {
      coastDetail.value = clampUnit((0.2 - altitude) / 0.12);
      if (coastDetail.value === 0) return;

      const x = wrapUnit((lng + 180) / 360);
      const y = (90 - lat) / 180;
      const cosLat = Math.max(0.08, Math.cos(lat * Math.PI / 180));
      // Paint a patch larger than the viewport and reuse it as the user pans.
      const width = Math.min(1, 2 ** Math.ceil(Math.log2(altitude * 0.55 * Math.max(1, aspect) / cosLat)));
      const height = 2 ** Math.ceil(Math.log2(altitude * 0.8));
      const bounds = coastBounds.value;
      const offsetX = wrapUnit(x - bounds.x);
      const offsetY = y - bounds.y;
      if (bounds.z === width && bounds.w === height &&
          (width === 1 || Math.abs(offsetX / width - 0.5) < 0.2) && Math.abs(offsetY / height - 0.5) < 0.2) return;

      const left = width === 1 ? 0 : x - width / 2;
      const top = y - height / 2;
      paintCoastlines(detail.context, land, left, top, width, height);
      detail.texture.needsUpdate = true;
      coastBounds.value = { x: left, y: top, z: width, w: height };
    },
    dispose() {
      material.dispose();
      paintMap.dispose();
      overviewPaintMap.dispose();
      highlightMap.dispose();
      overview.texture.dispose();
      detail.texture.dispose();
      overview.context.canvas.width = overview.context.canvas.height = 0;
      detail.context.canvas.width = detail.context.canvas.height = 0;
    }
  };
}
