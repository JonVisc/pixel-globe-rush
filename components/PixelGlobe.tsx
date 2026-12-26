"use client";

import Globe from "react-globe.gl";
import type { GlobeMethods, GlobeProps } from "react-globe.gl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { BufferAttribute, BufferGeometry, Line, LineBasicMaterial, Points, PointsMaterial, Vector3 } from "three";
import { idleGlobeOrbit } from "@/lib/globe-tour";
import { useCameraTransition } from "@/lib/camera-transition";
import { createGlobeSurface } from "@/lib/globe-grid";
import { cellFromPixelIndex, coordinateToCell, wrapUnit } from "@/lib/pixel-grid";
import type { ReactNode } from "react";
import type { DemoTile } from "@/lib/simulation/use-demo-art";
import type { PixelCell } from "@/lib/pixel-grid";
import { isPixelDrag, pointerTravel } from "@/lib/pixel-gesture";
import { logPixelInteraction } from "@/lib/pixel-logging";
import { loadLand } from "@/lib/land";
import { CONTENT_GROUP_COLOR } from "@/lib/pixel-content";
import type { PixelHighlights } from "@/lib/pixel-content";
import type { PaintedPixels, PaintInput } from "@/lib/pixel-paint";
import { pixelAreaGlobeAltitude } from "@/lib/pixel-area";
import type { PixelAreaFrame } from "@/lib/pixel-area";
import type { GlobeOrigin } from "@/lib/globe-origin";

type Props = {
  onSelect: (cell: PixelCell) => void;
  selected: PixelCell | null;
  offset: [number, number];
  painted: PaintedPixels;
  demos: DemoTile[];
  demoControl: ReactNode;
  pixelOverview?: Uint8Array;
  highlights?: PixelHighlights;
  paintInput?: PaintInput;
  focusArea?: { indices: number[]; frame: PixelAreaFrame };
  tour?: GlobeOrigin[];
  origin?: GlobeOrigin;
  rotating: boolean;
  onPauseRotation: () => void;
  onToggleRotation?: () => void;
};
const HOME_VIEW = { lat: 18, lng: -25 };

export default function PixelGlobe({ onSelect, selected, offset, painted, demos, demoControl, pixelOverview, highlights, paintInput, focusArea,
  tour, origin = HOME_VIEW, rotating, onPauseRotation, onToggleRotation }: Props) {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const container = useRef<HTMLDivElement>(null);
  const paintPointer = useRef<number | null>(null);
  const lastOverviewAltitude = useRef<number | undefined>(undefined);
  const framedArea = useRef<PixelAreaFrame | undefined>(undefined);
  const pointer = useRef<{ id: number; x: number; y: number; movement: number } | null>(null);
  const rotationFrame = useRef<number | undefined>(undefined);
  const { start: animateCamera, stop: stopCamera } = useCameraTransition();
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [surface, setSurface] = useState<ReturnType<typeof createGlobeSurface>>();
  const [failure, setFailure] = useState("");
  const showRenderer = Boolean(surface && dimensions.width > 0 && dimensions.height > 0);
  const isPainting = Boolean(paintInput);
  const selectedId = selected?.id;
  const selectedLat = selected?.lat;
  const selectedLon = selected?.lon;
  const selectedCol = selected?.col;
  const selectedRow = selected?.row;
  const aspect = dimensions.width / Math.max(1, dimensions.height);
  // Fit the default 50° perspective camera to the narrower viewport dimension.
  const overviewAltitude = Math.hypot(1, 1 / (Math.min(0.86, 0.9 * Math.max(aspect, 0.01)) * Math.tan(25 * Math.PI / 180))) - 1;
  const showAreaMarkers = !!focusArea && !highlights?.purchaseOutline &&
    highlights?.matching === focusArea.indices && focusArea.frame.globe.angle > 0.03;

  const centerGlobe = useCallback((lat: number, lng: number) => {
    const globe = globeRef.current;
    if (!globe) return;
    const from = globe.pointOfView();
    const longitudeDelta = (wrapUnit((lng - from.lng) / 360 + 0.5) - 0.5) * 360;
    const altitude = Math.min(from.altitude, overviewAltitude);
    animateCamera((progress) => {
      globe.pointOfView({
        lat: from.lat + (lat - from.lat) * progress,
        lng: from.lng + longitudeDelta * progress,
        altitude: from.altitude + (altitude - from.altitude) * progress
      });
    });
  }, [animateCamera, overviewAltitude]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const probe = document.createElement("canvas");
    const context = probe.getContext("webgl2");
    if (!context) {
      setFailure("The 3D globe requires WebGL 2. Switch to the equal-area map to explore.");
      return;
    }
    context.getExtension("WEBGL_lose_context")?.loseContext();
    const observer = new ResizeObserver(([entry]) => {
      setDimensions({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height)
      });
    });
    observer.observe(element);
    let active = true;
    let globeSurface: ReturnType<typeof createGlobeSurface> | undefined;
    loadLand().then((land) => {
      if (!active) return;
      globeSurface = createGlobeSurface(land);
      setSurface(globeSurface);
    })
      .catch(() => {
        if (active) setFailure("The globe coastlines could not load. Try the equal-area map.");
      });
    return () => {
      active = false;
      observer.disconnect();
      globeSurface?.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    if (!showRenderer) return;
    const globe = globeRef.current;
    if (!globe) return;
    const renderer = globe.renderer();
    return () => {
      globe.pauseAnimation();
      // The globe library disposes the renderer but leaves its WebGL context active.
      renderer.forceContextLoss();
    };
  }, [showRenderer]);

  const onGlobeReady = useCallback(() => {
    setReady(true);
  }, []);

  const updateView: NonNullable<GlobeProps["onZoom"]> = useCallback(({ lat, lng, altitude }) => {
    const globe = globeRef.current;
    if (!globe || dimensions.height === 0) return;
    // Leave neighboring cells in view. High latitudes need more zoom to resolve columns.
    const minAltitude = 0.025 * Math.max(0.15, Math.cos(lat * Math.PI / 180));
    globe.controls().minDistance = globe.getGlobeRadius() * (1 + minAltitude);
    surface?.updateCoastlines(lat, lng, altitude, (dimensions.width + 2 * Math.abs(offset[0])) / dimensions.height);
  }, [dimensions, offset, surface]);

  useLayoutEffect(() => {
    const globe = globeRef.current;
    if (!ready || !globe || !surface) return;
    const previousOverview = lastOverviewAltitude.current;
    const currentView = globe.pointOfView();
    const openingArea = focusArea && framedArea.current !== focusArea.frame;
    if (openingArea) {
      const { lat, lng } = focusArea.frame.globe;
      globe.pointOfView({ lat, lng, altitude: pixelAreaGlobeAltitude(focusArea.frame.globe, aspect, overviewAltitude) }, 0);
      framedArea.current = focusArea.frame;
    } else if (previousOverview === undefined) {
      globe.pointOfView({ ...origin, altitude: overviewAltitude }, 0);
    } else if (overviewAltitude !== previousOverview && Math.abs(currentView.altitude - previousOverview) < 0.01) {
      globe.pointOfView({ ...currentView, altitude: overviewAltitude }, 0);
    }
    lastOverviewAltitude.current = overviewAltitude;

    if (selectedLat !== undefined && selectedLon !== undefined && selectedCol !== undefined && selectedRow !== undefined) {
      const { x, y, z } = globe.getCoords(selectedLat, selectedLon);
      const radius = globe.getGlobeRadius();
      surface.select(selectedCol, selectedRow, { x: x / radius, y: y / radius, z: z / radius });
      if (!openingArea) centerGlobe(selectedLat, selectedLon);
    } else {
      stopCamera();
      surface.select(-1, -1, { x: 0, y: 0, z: 0 });
    }
  }, [aspect, centerGlobe, origin, focusArea, ready, selectedLat, selectedLon, selectedCol, selectedRow, stopCamera, surface, overviewAltitude]);

  useLayoutEffect(() => {
    const globe = globeRef.current;
    if (!ready || !globe || !tour) return;
    const geometry = new BufferGeometry().setFromPoints(tour.map(({ lat, lng }) => {
      const { x, y, z } = globe.getCoords(lat, lng, 0.0003);
      return new Vector3(x, y, z);
    }));
    const material = new LineBasicMaterial({ color: 0xff5555, transparent: true, opacity: 0.65, depthWrite: false });
    const line = new Line(geometry, material);
    const scene = globe.scene();
    scene.add(line);
    return () => {
      scene.remove(line);
      geometry.dispose();
      material.dispose();
    };
  }, [ready, tour]);

  useLayoutEffect(() => {
    const globe = globeRef.current;
    if (!globe || !ready || !focusArea || !showAreaMarkers) return;
    // Keep subpixel selections visible from far away using one depth-tested point cloud.
    const positions = new Float32Array(focusArea.indices.length * 3);
    focusArea.indices.forEach((index, position) => {
      const { lat, lon } = cellFromPixelIndex(index);
      const { x, y, z } = globe.getCoords(lat, lon, 0.0003);
      positions.set([x, y, z], position * 3);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    const material = new PointsMaterial({ color: CONTENT_GROUP_COLOR, size: 3, sizeAttenuation: false });
    const markers = new Points(geometry, material);
    const scene = globe.scene();
    scene.add(markers);
    return () => {
      scene.remove(markers);
      geometry.dispose();
      material.dispose();
    };
  }, [focusArea, ready, showAreaMarkers]);

  useEffect(() => {
    if (ready && globeRef.current) updateView(globeRef.current.pointOfView());
  }, [ready, updateView]);

  useLayoutEffect(() => {
    surface?.paint(painted, demos);
  }, [painted, demos, surface]);

  useLayoutEffect(() => {
    surface?.paintOverview(pixelOverview);
  }, [pixelOverview, surface]);

  useLayoutEffect(() => {
    surface?.highlight(highlights);
  }, [highlights, surface]);

  useLayoutEffect(() => {
    if (ready && globeRef.current) globeRef.current.controls().enableRotate = !isPainting;
  }, [isPainting, ready]);

  const stopRotation = useCallback(() => {
    if (rotationFrame.current !== undefined) cancelAnimationFrame(rotationFrame.current);
    rotationFrame.current = undefined;
  }, []);

  useLayoutEffect(() => {
    const globe = globeRef.current;
    if (!ready || !rotating || !globe) return;
    stopCamera();
    const orbit = idleGlobeOrbit(globe.pointOfView());
    let elapsed = 0;
    let previousFrame: number | undefined;

    const rotate = (now: number) => {
      elapsed += Math.min(0.1, (now - (previousFrame ?? now)) / 1000);
      previousFrame = now;
      globe.pointOfView(orbit(elapsed), 0);
      rotationFrame.current = requestAnimationFrame(rotate);
    };
    rotationFrame.current = requestAnimationFrame(rotate);
    return stopRotation;
  }, [ready, rotating, stopCamera, stopRotation]);

  function pauseForInteraction(target: EventTarget | null) {
    const globe = globeRef.current;
    if (!ready || !globe || target !== globe.renderer().domElement) return;
    stopRotation();
    onPauseRotation();
    stopCamera();
  }

  function paintCell(globe: GlobeMethods, event: PointerEvent<HTMLDivElement>) {
    const bounds = globe.renderer().domElement.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height) return null;
    const coords = globe.toGlobeCoords(x, y);
    return coords ? coordinateToCell(coords.lat, coords.lng) : null;
  }

  function beginPointer(event: PointerEvent<HTMLDivElement>) {
    const globe = globeRef.current;
    pauseForInteraction(event.target);
    if (!event.isPrimary) {
      pointer.current = null;
      paintPointer.current = null;
      paintInput?.end();
      return;
    }
    if (event.button !== 0 || !ready || !globe || event.target !== globe.renderer().domElement) return;
    if (paintInput) {
      const cell = paintCell(globe, event);
      if (!cell) return;
      paintPointer.current = event.pointerId;
      paintInput.begin(cell);
      return;
    }
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, movement: 0 };
  }

  function trackDrag(event: PointerEvent<HTMLDivElement>) {
    if (paintPointer.current === event.pointerId && globeRef.current) {
      paintInput?.move(paintCell(globeRef.current, event));
      return;
    }
    const start = pointer.current;
    if (start?.id === event.pointerId) {
      start.movement = pointerTravel(start.movement, event.clientX - start.x, event.clientY - start.y);
    }
  }

  function selectAtPointer(event: PointerEvent<HTMLDivElement>) {
    if (paintPointer.current === event.pointerId) {
      trackDrag(event);
      paintPointer.current = null;
      paintInput?.end();
      return;
    }
    if (paintInput) return;
    trackDrag(event);
    const start = pointer.current;
    const globe = globeRef.current;
    const release = { pointerId: event.pointerId, time: event.timeStamp };
    if (!ready || !globe || start?.id !== event.pointerId) {
      logPixelInteraction("globe", "click ignored", { ...release, reason: ready && globe ? "no matching press" : "globe not ready" });
      return;
    }
    pointer.current = null;
    if (isPixelDrag(start.movement)) {
      logPixelInteraction("globe", "click ignored", { ...release, reason: "drag", startX: start.x, startY: start.y, movementPx: start.movement });
      return;
    }
    const bounds = globe.renderer().domElement.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const hitTest = { ...release, canvasX: x, canvasY: y, offset, movementPx: start.movement };
    if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height) {
      logPixelInteraction("globe", "click ignored", { ...hitTest, reason: "outside canvas" });
      return;
    }

    // Cast at release instead of using the previous frame's hover intersection.
    const coordinates = globe.toGlobeCoords(x, y);
    if (!coordinates) {
      logPixelInteraction("globe", "click ignored", { ...hitTest, reason: "ray missed globe" });
      return;
    }
    const cell = coordinateToCell(coordinates.lat, coordinates.lng);
    logPixelInteraction("globe", "click resolved", { ...hitTest, lat: coordinates.lat, lon: coordinates.lng, cellId: cell.id });
    if (cell.id === selectedId) centerGlobe(cell.lat, cell.lon);
    onSelect(cell);
  }

  function clearPointer(event: PointerEvent<HTMLDivElement>) {
    if (paintPointer.current === event.pointerId) {
      paintPointer.current = null;
      paintInput?.end();
    }
    if (pointer.current?.id !== event.pointerId) return;
    pointer.current = null;
    logPixelInteraction("globe", "pointer cancelled", { pointerId: event.pointerId, time: event.timeStamp, reason: event.type });
  }

  return (
    <div ref={container} className={isPainting ? "globe-wrap is-painting" : "globe-wrap"}
      onPointerDownCapture={beginPointer}
      onPointerMoveCapture={trackDrag}
      onPointerUpCapture={selectAtPointer}
      onPointerCancelCapture={clearPointer}
      onLostPointerCapture={clearPointer}
      onWheelCapture={(event) => pauseForInteraction(event.target)}>
      {failure && <p className="globe-loading" role="status">{failure}</p>}
      {!surface && !failure && <p className="globe-loading" role="status">Preparing the globe…</p>}
      {surface && showRenderer && (
        <Globe
          ref={globeRef}
          width={dimensions.width}
          height={dimensions.height}
          globeOffset={offset}
          backgroundColor="rgba(0,0,0,0)"
          globeMaterial={surface.material}
          globeCurvatureResolution={1}
          atmosphereColor="#5aa8ff"
          atmosphereAltitude={0.16}
          enablePointerInteraction={false}
          onGlobeReady={onGlobeReady}
          onZoom={updateView}
          animateIn={false}
        />
      )}
      {ready && onToggleRotation && <div className="map-tools">
        {demoControl}
        <button type="button" onClick={onToggleRotation}>{rotating ? "Pause rotation" : "Resume rotation"}</button>
      </div>}
    </div>
  );
}
