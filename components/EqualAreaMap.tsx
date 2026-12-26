"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, TouchEvent } from "react";
import { createCanvasContext } from "@/lib/canvas";
import { clamp, clampUnit } from "@/lib/math";
import { useCameraTransition } from "@/lib/camera-transition";
import { createLandMask, drawLand, loadLand } from "@/lib/land";
import { cellFromIndex, COLUMNS, pixelIndex, project, projectedToCell, ROWS, WORLD_WIDTH_KM, WORLD_HEIGHT_KM, wrapUnit } from "@/lib/pixel-grid";
import type { GlobeOrigin } from "@/lib/globe-origin";
import type { ReactNode } from "react";
import type { DemoTile } from "@/lib/simulation/use-demo-art";
import type { PixelCell } from "@/lib/pixel-grid";
import { isPixelDrag, pointerTravel } from "@/lib/pixel-gesture";
import { logPixelInteraction } from "@/lib/pixel-logging";
import { CONTENT_GROUP_COLOR, OWNER_GROUP_COLOR, SEARCH_AREA_COLOR } from "@/lib/pixel-content";
import type { PixelHighlights } from "@/lib/pixel-content";
import { waterPaintColor, WATER_TINT } from "@/lib/pixel-paint";
import type { PaintedPixels, PaintInput } from "@/lib/pixel-paint";
import type { PixelAreaFrame } from "@/lib/pixel-area";
import { PIXEL_OVERVIEW_COLUMNS, PIXEL_OVERVIEW_ROWS, PIXEL_OVERVIEW_SCALE } from "@/lib/pixel-feed";
import { isAtlanticAccent } from "@/lib/atlantic-wordmark";
import { PIXEL_EDGE } from "@/lib/pixel-outline";

type Props = {
  tour?: GlobeOrigin[];
  selected: PixelCell | null;
  onSelect: (cell: PixelCell) => void;
  offset: [number, number];
  painted: PaintedPixels;
  demos: DemoTile[];
  demoControl: ReactNode;
  pixelOverview?: Uint8Array;
  highlights?: PixelHighlights;
  paintInput?: PaintInput;
  areaFrame?: PixelAreaFrame["map"];
};
type View = { x: number; y: number; zoom: number };
const WORLD_VIEW: View = { x: 0.5, y: 0.5, zoom: 1 };
const MAX_ZOOM = 256;

function worldSize(width: number, height: number, zoom: number) {
  const ratio = WORLD_WIDTH_KM / WORLD_HEIGHT_KM;
  const worldWidth = Math.min(width, height * ratio) * zoom;
  return { worldWidth, worldHeight: worldWidth / ratio };
}

function clampZoom(zoom: number) {
  return clamp(zoom, 1, MAX_ZOOM);
}

function pixelCanvas(width: number, height: number) {
  const context = createCanvasContext(width, height);
  if (!context) return;
  return { canvas: context.canvas, context, image: context.createImageData(width, height) };
}

export default function EqualAreaMap({ tour, selected, onSelect, offset, painted, demos, demoControl, pixelOverview, highlights, paintInput, areaFrame }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const track = useMemo(() => tour?.map(({ lat, lng }) => project(lat, lng)), [tour]);
  const redraw = useRef<(() => void) | null>(null);
  const [view, setView] = useState(() => selected ? { ...WORLD_VIEW, x: project(selected.lat, selected.lon).x } : WORLD_VIEW);
  const [land, setLand] = useState<Awaited<ReturnType<typeof loadLand>>>();
  const [landError, setLandError] = useState(false);
  const landMask = useMemo(() => land && createLandMask(land, (lat) => project(lat, 0).y), [land]);
  const overviewCanvas = useMemo(() => {
    if (pixelOverview?.length !== PIXEL_OVERVIEW_COLUMNS * PIXEL_OVERVIEW_ROWS * 4) return;
    const layer = pixelCanvas(PIXEL_OVERVIEW_COLUMNS, PIXEL_OVERVIEW_ROWS);
    if (!layer) return;
    layer.image.data.set(pixelOverview);
    layer.context.putImageData(layer.image, 0, 0);
    return layer.canvas;
  }, [pixelOverview]);
  const paintCanvases = useMemo(() => {
    if (painted.size < 30_000) return;
    const water = pixelCanvas(COLUMNS, ROWS);
    const land = pixelCanvas(COLUMNS, ROWS);
    if (!water || !land) return;
    for (const [index, color] of painted) {
      const rgb = Number.parseInt(color.slice(1), 16);
      const offset = index * 4;
      const accent = isAtlanticAccent(index, color);
      for (const [channel, tint] of WATER_TINT.entries()) {
        const value = (rgb >> ((2 - channel) * 8)) & 255;
        water.image.data[offset + channel] = accent ? value : (value + tint) / 2;
        land.image.data[offset + channel] = value;
      }
      water.image.data[offset + 3] = land.image.data[offset + 3] = 255;
    }
    water.context.putImageData(water.image, 0, 0);
    land.context.putImageData(land.image, 0, 0);
    return { water: water.canvas, land: land.canvas };
  }, [painted]);
  const paintPointer = useRef<number | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; view: View; movement: number } | null>(null);
  const pinch = useRef<{ distance: number; zoom: number; worldX: number; worldY: number } | null>(null);
  const { start: animateCamera, stop: stopCamera } = useCameraTransition();
  const atWorldView = view.zoom === WORLD_VIEW.zoom && view.x === WORLD_VIEW.x && view.y === WORLD_VIEW.y;

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !areaFrame) return;
    stopCamera();
    const { x, y, width, height } = areaFrame;
    function fit(viewportWidth: number, viewportHeight: number) {
      if (!viewportWidth || !viewportHeight) return;
      const { worldWidth, worldHeight } = worldSize(viewportWidth, viewportHeight, 1);
      const zoom = Math.min(0.8 * viewportWidth / (width * worldWidth), 0.8 * viewportHeight / (height * worldHeight));
      setView({ x, y, zoom: clampZoom(zoom) });
    }
    const observer = new ResizeObserver(([entry]) => fit(entry.contentRect.width, entry.contentRect.height));
    observer.observe(element);
    const bounds = element.getBoundingClientRect();
    fit(bounds.width, bounds.height);
    return () => observer.disconnect();
  }, [areaFrame, stopCamera]);

  useEffect(() => {
    let active = true;
    loadLand().then((data) => { if (active) setLand(data); })
      .catch(() => { if (active) setLandError(true); });
    return () => { active = false; };
  }, []);

  const draw = useCallback(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const { width, height } = element.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(width * ratio);
    const pixelsHigh = Math.round(height * ratio);
    if (element.width !== pixelsWide) element.width = pixelsWide;
    if (element.height !== pixelsHigh) element.height = pixelsHigh;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const { worldWidth, worldHeight } = worldSize(width, height, view.zoom);
    const left = width / 2 + offset[0] - view.x * worldWidth;
    const top = height / 2 + offset[1] - view.y * worldHeight;
    context.save();
    context.beginPath();
    context.rect(0, top, width, worldHeight);
    context.clip();
    context.fillStyle = "#081e33";
    context.fillRect(0, top, width, worldHeight);
    const firstTile = Math.floor(-left / worldWidth);
    const lastTile = Math.ceil((width - left) / worldWidth) - 1;
    if (land) {
      context.fillStyle = "#1e5370";
      context.strokeStyle = "#4a93aa";
      context.lineWidth = 0.7;
      for (let tile = firstTile; tile <= lastTile; tile++) {
        const tileLeft = left + tile * worldWidth;
        context.save();
        context.translate(tileLeft, top);
        drawLand(context, land, worldWidth, worldHeight, (lat) => project(lat, 0).y);
        context.restore();
      }
    }

    // Render simulations underneath real paint without rebuilding the ownership canvases.
    if (demos.length) {
      context.save();
      context.imageSmoothingEnabled = false;
      for (let tile = firstTile; tile <= lastTile; tile++) {
        for (const { art, canvas } of demos) {
          const site = art.site;
          const x = left + (tile + site.left / COLUMNS) * worldWidth;
          const y = top + site.top / ROWS * worldHeight;
          context.drawImage(canvas, x, y, site.width / COLUMNS * worldWidth, site.height / ROWS * worldHeight);
        }
      }
      context.restore();
    }

    if (overviewCanvas) {
      context.save();
      context.imageSmoothingEnabled = false;
      for (let tile = firstTile; tile <= lastTile; tile++) {
        context.drawImage(overviewCanvas, 0, 0, COLUMNS / PIXEL_OVERVIEW_SCALE, ROWS / PIXEL_OVERVIEW_SCALE,
          left + tile * worldWidth, top, worldWidth, worldHeight);
      }
      context.restore();
    }

    if (paintCanvases) {
      for (let tile = firstTile; tile <= lastTile; tile++) {
        const tileLeft = left + tile * worldWidth;
        context.save();
        context.imageSmoothingEnabled = false;
        context.drawImage(paintCanvases.water, tileLeft, top, worldWidth, worldHeight);
        if (landMask) {
          context.translate(tileLeft, top);
          context.scale(worldWidth, worldHeight);
          context.clip(landMask, "evenodd");
          context.drawImage(paintCanvases.land, 0, 0, 1, 1);
        }
        context.restore();
      }
    } else if (painted.size) {
      const dx = worldWidth / COLUMNS;
      const dy = worldHeight / ROWS;
      for (let tile = firstTile; tile <= lastTile; tile++) {
        const tileLeft = left + tile * worldWidth;
        const visible = [];
        for (const [index, color] of painted) {
          const x = tileLeft + (index % COLUMNS) * dx;
          const y = top + Math.floor(index / COLUMNS) * dy;
          if (x + dx <= 0 || x >= width || y + dy <= 0 || y >= height) continue;
          context.fillStyle = isAtlanticAccent(index, color) ? color : waterPaintColor(color);
          context.fillRect(x, y, dx, dy);
          visible.push({ x, y, color });
        }
        if (!landMask || !visible.length) continue;
        context.save();
        context.translate(tileLeft, top);
        context.scale(worldWidth, worldHeight);
        context.clip(landMask, "evenodd");
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        for (const { x, y, color } of visible) {
          context.fillStyle = color;
          context.fillRect(x, y, dx, dy);
        }
        context.restore();
      }
    }

    function grid(columns: number, rows: number, color: string) {
      if (!context) return;
      const dx = worldWidth / columns;
      const dy = worldHeight / rows;
      context.strokeStyle = color;
      context.lineWidth = 1;
      context.beginPath();
      for (let x = ((left % dx) + dx) % dx; x < width; x += dx) {
        context.moveTo(x, 0);
        context.lineTo(x, height);
      }
      for (let y = ((top % dy) + dy) % dy; y < height; y += dy) {
        context.moveTo(0, y);
        context.lineTo(width, y);
      }
      context.stroke();
    }
    if (worldWidth / COLUMNS >= 5 && worldHeight / ROWS >= 5) {
      grid(COLUMNS, ROWS, "#a2d6ea37");
    } else {
      grid(12, 4, "#a2d6ea24");
    }

    const dx = worldWidth / COLUMNS;
    const dy = worldHeight / ROWS;
    if (track) {
      context.save();
      context.strokeStyle = "rgba(255, 85, 85, 0.6)";
      context.lineWidth = 1.5;
      context.beginPath();
      for (let tile = firstTile; tile <= lastTile; tile++) {
        const tileLeft = left + tile * worldWidth;
        context.moveTo(tileLeft + track[0].x * worldWidth, top + track[0].y * worldHeight);
        for (let i = 1; i < track.length; i++) {
          const { x, y } = track[i];
          const previous = track[i - 1];
          // Draw the date-line crossing at both edges of the repeated world.
          const jump = Math.round(x - previous.x);
          if (jump) {
            context.lineTo(tileLeft + (x - jump) * worldWidth, top + y * worldHeight);
            context.moveTo(tileLeft + (previous.x + jump) * worldWidth, top + previous.y * worldHeight);
          }
          context.lineTo(tileLeft + x * worldWidth, top + y * worldHeight);
        }
      }
      context.stroke();
      context.restore();
    }
    if (highlights) {
      const groups = [
        { indices: highlights.other, color: OWNER_GROUP_COLOR },
        { indices: highlights.purchaseOutline ? [] : highlights.matching, color: CONTENT_GROUP_COLOR }
      ];
      context.lineWidth = 1.5;
      for (const { indices, color } of groups) {
        context.strokeStyle = color;
        for (let tile = firstTile; tile <= lastTile; tile++) {
          const tileLeft = left + tile * worldWidth;
          for (const index of indices) {
            const x = tileLeft + (index % COLUMNS) * dx;
            const y = top + Math.floor(index / COLUMNS) * dy;
            if (x + dx < 0 || x >= width || y + dy < 0 || y >= height) continue;
            context.strokeRect(x, y, Math.max(2, dx), Math.max(2, dy));
          }
        }
      }
      for (const { outline, color } of [
        { outline: highlights.purchaseOutline, color: CONTENT_GROUP_COLOR },
        { outline: highlights.search, color: SEARCH_AREA_COLOR }
      ]) {
        if (!outline?.size) continue;
        context.save();
        context.strokeStyle = color;
        context.lineWidth = 2.5;
        context.lineCap = "round";
        context.beginPath();
        for (let tile = firstTile; tile <= lastTile; tile++) {
          const tileLeft = left + tile * worldWidth;
          for (const [index, edges] of outline) {
            const x = tileLeft + (index % COLUMNS) * dx;
            const y = top + Math.floor(index / COLUMNS) * dy;
            if (x + dx < 0 || x >= width || y + dy < 0 || y >= height) continue;
            if (edges & PIXEL_EDGE.west) { context.moveTo(x, y); context.lineTo(x, y + dy); }
            if (edges & PIXEL_EDGE.east) { context.moveTo(x + dx, y); context.lineTo(x + dx, y + dy); }
            if (edges & PIXEL_EDGE.north) { context.moveTo(x, y); context.lineTo(x + dx, y); }
            if (edges & PIXEL_EDGE.south) { context.moveTo(x, y + dy); context.lineTo(x + dx, y + dy); }
          }
        }
        context.stroke();
        context.restore();
      }
    }

    if (selected) {
      const index = pixelIndex(selected);
      const inOwnershipGroup = highlights?.matching.includes(index) || highlights?.other.includes(index);
      const y = top + selected.row * dy;
      for (let tile = firstTile; tile <= lastTile; tile++) {
        const x = left + selected.col * dx + tile * worldWidth;
        context.fillStyle = "#ffe39780";
        context.strokeStyle = "#ffe397";
        context.lineWidth = 1.5;
        if (!inOwnershipGroup) context.fillRect(x, y, dx, dy);
        context.strokeRect(x, y, dx, dy);
        if (dx < 12 || dy < 12) {
          context.strokeRect(x + dx / 2 - 6, y + dy / 2 - 6, 12, 12);
        }
      }
    }
    context.restore();
  }, [demos, land, landMask, offset, painted, highlights, selected, track, view, overviewCanvas, paintCanvases]);

  useLayoutEffect(() => {
    redraw.current = draw;
    draw();
  }, [draw]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() => redraw.current?.());
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    function wheel(event: WheelEvent) {
      if (!element || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      stopCamera();
      const { left, top, width, height } = element.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
      const x = event.clientX - left - width / 2 - offset[0];
      const y = event.clientY - top - height / 2 - offset[1];
      setView((current) => {
        const zoom = clampZoom(current.zoom * Math.exp(-delta * 0.0025));
        if (zoom === current.zoom) return current;
        if (zoom === 1) return WORLD_VIEW;
        const { worldWidth, worldHeight } = worldSize(width, height, current.zoom);
        const scale = 1 - current.zoom / zoom;
        return { x: wrapUnit(current.x + x / worldWidth * scale), y: clampUnit(current.y + y / worldHeight * scale), zoom };
      });
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [offset, stopCamera]);

  useEffect(() => {
    if (!selected) stopCamera();
  }, [selected, stopCamera]);

  function zoomBy(factor: number) {
    stopCamera();
    setView((current) => {
      const zoom = clampZoom(current.zoom * factor);
      if (zoom === 1) return WORLD_VIEW;
      const center = current.zoom === 1 && selected ? project(selected.lat, selected.lon) : current;
      return { ...center, zoom };
    });
  }

  function select(cell: PixelCell) {
    const center = project(cell.lat, cell.lon);
    onSelect(cell);
    const deltaX = wrapUnit(center.x - view.x + 0.5) - 0.5;
    const y = view.zoom === 1 ? 0.5 : center.y;
    animateCamera((progress) => {
      setView({ x: wrapUnit(view.x + deltaX * progress), y: view.y + (y - view.y) * progress, zoom: view.zoom });
    });
  }

  function mapHit(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const { width, height } = bounds;
    const { worldWidth, worldHeight } = worldSize(width, height, view.zoom);
    const worldX = view.x + (x - width / 2 - offset[0]) / worldWidth;
    const worldY = view.y + (y - height / 2 - offset[1]) / worldHeight;
    const onCanvas = width > 0 && height > 0 && x >= 0 && x <= width && y >= 0 && y <= height;
    const cell = onCanvas && worldY >= 0 && worldY <= 1 ? projectedToCell(worldX, worldY) : null;
    return { x, y, worldX, worldY, onCanvas, cell };
  }

  function zoomWithTouch(event: TouchEvent<HTMLCanvasElement>) {
    if (paintInput || event.touches.length !== 2) return;
    const [first, second] = [event.touches[0], event.touches[1]];
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (first.clientX + second.clientX) / 2 - bounds.left - bounds.width / 2 - offset[0];
    const y = (first.clientY + second.clientY) / 2 - bounds.top - bounds.height / 2 - offset[1];
    const distance = Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY));
    if (!pinch.current) {
      stopCamera();
      drag.current = null;
      const { worldWidth, worldHeight } = worldSize(bounds.width, bounds.height, view.zoom);
      pinch.current = { distance, zoom: view.zoom, worldX: view.x + x / worldWidth, worldY: view.y + y / worldHeight };
      return;
    }
    const start = pinch.current;
    const zoom = clampZoom(start.zoom * distance / start.distance);
    const { worldWidth, worldHeight } = worldSize(bounds.width, bounds.height, zoom);
    setView(zoom === 1 ? WORLD_VIEW : { x: wrapUnit(start.worldX - x / worldWidth), y: clampUnit(start.worldY - y / worldHeight), zoom });
  }

  function endPinch(event: TouchEvent<HTMLCanvasElement>) {
    if (event.touches.length < 2) pinch.current = null;
  }

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    stopCamera();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (paintInput) {
      const { cell } = mapHit(event);
      if (!cell) return;
      paintPointer.current = event.pointerId;
      paintInput.begin(cell);
      return;
    }
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view, movement: 0 };
  }

  function pan(event: PointerEvent<HTMLCanvasElement>) {
    if (paintPointer.current === event.pointerId) {
      paintInput?.move(mapHit(event).cell);
      return;
    }
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start.movement = pointerTravel(start.movement, dx, dy);
    if (!isPixelDrag(start.movement) || start.view.zoom === 1) return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    const { x, y, zoom } = start.view;
    const { worldWidth, worldHeight } = worldSize(width, height, zoom);
    setView({
      x: wrapUnit(x - dx / worldWidth),
      y: clampUnit(y - dy / worldHeight),
      zoom
    });
  }

  function endDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (paintPointer.current === event.pointerId) {
      paintPointer.current = null;
      paintInput?.move(mapHit(event).cell);
      paintInput?.end();
      return;
    }
    const start = drag.current;
    const release = { pointerId: event.pointerId, time: event.timeStamp };
    if (!start || start.id !== event.pointerId) {
      logPixelInteraction("map", "click ignored", { ...release, reason: "no matching press" });
      return;
    }
    drag.current = null;
    const movementPx = pointerTravel(start.movement, event.clientX - start.x, event.clientY - start.y);
    if (isPixelDrag(movementPx)) {
      logPixelInteraction("map", "click ignored", { ...release, reason: "drag", startX: start.x, startY: start.y, movementPx });
      return;
    }
    const { x, y, worldX, worldY, onCanvas, cell } = mapHit(event);
    const hitTest = { ...release, canvasX: x, canvasY: y, offset, zoom: view.zoom, movementPx };
    if (!cell) {
      logPixelInteraction("map", "click ignored", { ...hitTest, reason: onCanvas ? "outside world map" : "outside canvas", worldX, worldY });
      return;
    }
    logPixelInteraction("map", "click resolved", { ...hitTest, worldX, worldY, cellId: cell.id });
    select(cell);
  }

  function clearPointer(event: PointerEvent<HTMLCanvasElement>) {
    if (paintPointer.current === event.pointerId) {
      paintPointer.current = null;
      paintInput?.end();
    }
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    logPixelInteraction("map", "pointer cancelled", { pointerId: event.pointerId, time: event.timeStamp, reason: event.type });
  }

  function navigate(event: KeyboardEvent<HTMLCanvasElement>) {
    if (event.defaultPrevented) return;
    const moves: Record<string, [number, number] | undefined> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
      Enter: [0, 0], " ": [0, 0]
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const cell = selected ?? projectedToCell(view.x, view.y);
    select(cellFromIndex(cell.col + move[0], cell.row + move[1]));
  }

  return (
    <div className="map-wrap">
      <canvas ref={canvas} className={paintInput ? "map-canvas is-painting" : "map-canvas"} tabIndex={0}
        aria-label="Equal-area world map. Use arrow keys to select adjacent pixels."
        onPointerDown={startDrag} onPointerMove={pan} onPointerUp={endDrag}
        onTouchStart={zoomWithTouch} onTouchMove={zoomWithTouch} onTouchEnd={endPinch} onTouchCancel={endPinch}
        onPointerCancel={clearPointer}
        onLostPointerCapture={clearPointer}
        onKeyDown={navigate} />
      {landError && <p role="status" className="map-error">Coastlines unavailable. Pixel selection is still available.</p>}
      <div className="map-tools" aria-label="Map controls">
        {demoControl}
        <button type="button" onClick={() => zoomBy(0.5)} disabled={view.zoom === 1} aria-label="Zoom out">−</button>
        <button type="button" onClick={() => zoomBy(2)} disabled={view.zoom === MAX_ZOOM} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => { stopCamera(); setView(WORLD_VIEW); }} disabled={atWorldView}>World view</button>
      </div>
    </div>
  );
}
