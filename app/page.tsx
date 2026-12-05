"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import EqualAreaMap from "@/components/EqualAreaMap";
import { useCameraTransition } from "@/lib/camera-transition";
import { CELL_AREA_KM2, LAND_EQUIVALENT_CELLS } from "@/lib/pixel-grid";
import type { PixelCell } from "@/lib/pixel-grid";
import { logPixelInteraction } from "@/lib/pixel-logging";
import type { PlaceInfo } from "@/lib/place-info";

const PixelGlobe = dynamic(() => import("@/components/PixelGlobe"), {
  ssr: false,
  loading: () => <div className="globe-loading" role="status">Preparing the globe…</div>
});

type View = "globe" | "map";
type Lookup = { id: string; place?: PlaceInfo; error?: boolean };
const CENTER: [number, number] = [0, 0];

export default function Home() {
  const [view, setView] = useState<View>("globe");
  const [selected, setSelected] = useState<PixelCell | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [offset, setOffset] = useState(CENTER);
  const [resetCount, setResetCount] = useState(0);
  const workspace = useRef<HTMLElement>(null);
  const panel = useRef<HTMLElement>(null);
  const currentOffset = useRef(CENTER);
  const targetOffset = useRef(CENTER);
  const { start: animateOffset } = useCameraTransition();
  const hasSelection = selected !== null;
  const selectedId = selected?.id;
  const select = useCallback((cell: PixelCell) => {
    logPixelInteraction(view, "pixel selected", { ...cell, repeated: cell.id === selectedId });
    setSelected((current) => current?.id === cell.id ? current : cell);
  }, [selectedId, view]);

  function logPointerRelease(event: PointerEvent<HTMLElement>) {
    if (process.env.NODE_ENV === "production") return;
    const stage = event.currentTarget.getBoundingClientRect();
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest(".info-panel, .map-tools, .map-credits");
    logPixelInteraction(view, "pointer released", {
      pointerId: event.pointerId,
      time: event.timeStamp,
      pointerType: event.pointerType,
      button: event.button,
      clientX: event.clientX,
      clientY: event.clientY,
      viewX: event.clientX - stage.left,
      viewY: event.clientY - stage.top,
      target: control?.className || target?.tagName.toLowerCase(),
      selectedId
    });
  }

  useLayoutEffect(() => {
    const stage = workspace.current;
    const details = panel.current;
    function moveOffset(x: number, y: number) {
      if (targetOffset.current[0] === x && targetOffset.current[1] === y) return;
      targetOffset.current = [x, y];
      const [fromX, fromY] = currentOffset.current;
      animateOffset((progress) => {
        const next: [number, number] = [fromX + (x - fromX) * progress, fromY + (y - fromY) * progress];
        currentOffset.current = next;
        setOffset(next);
      });
    }

    if (!hasSelection || !stage || !details) {
      moveOffset(...CENTER);
      return;
    }

    function updateOffset() {
      if (!stage || !details) return;
      const viewBounds = stage.getBoundingClientRect();
      const panelBounds = details.getBoundingClientRect();
      const bottomDocked = Math.abs(panelBounds.left - viewBounds.left - (viewBounds.right - panelBounds.right)) < 1;
      const x = bottomDocked ? 0 : (panelBounds.left - viewBounds.right) / 2;
      const y = bottomDocked ? (panelBounds.top - viewBounds.bottom) / 2 : 0;
      moveOffset(x, y);
    }

    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(stage);
    observer.observe(details);
    return () => observer.disconnect();
  }, [animateOffset, hasSelection]);

  useEffect(() => {
    if (!hasSelection) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") setSelected(null);
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [hasSelection]);

  useEffect(() => {
    if (!selected) return;
    const { id, lat, lon } = selected;
    const controller = new AbortController();
    fetch(`/api/place?lat=${lat}&lon=${lon}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Place lookup failed.");
        const place: PlaceInfo = await response.json();
        if (!controller.signal.aborted) setLookup({ id, place });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup({ id, error: true });
      });

    return () => controller.abort();
  }, [selected]);

  const result = lookup?.id === selected?.id ? lookup : null;
  const place = result?.place;
  const title = place?.neighborhood || place?.locality || (place?.nearby && `Near ${place.nearby}`) ||
    place?.region || place?.country || (place?.surface === "water" ? "Water" : "Selected pixel");
  const wikipediaPlace = place?.neighborhood || place?.locality || place?.nearby;
  const wikipediaQuery = [...new Set([place?.neighborhood, place?.locality || place?.nearby, place?.region].filter(Boolean))].join(", ");
  const complete = Boolean(result);

  return (
    <main className="app-shell">
      <header className="topbar">
        <h1 className="brand-heading">
          <Link className="brand" href="/" aria-label="Pixel Earth home" onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            setView("globe");
            setSelected(null);
            setLookup(null);
            setResetCount((count) => count + 1);
          }}>
            <span className="brand-mark" aria-hidden="true">◈</span>
            <span>PIXEL<span className="brand-light">EARTH</span></span>
          </Link>
        </h1>
        <div className="view-switch" role="group" aria-label="Earth view">
          <button type="button" aria-pressed={view === "globe"} onClick={() => setView("globe")}>Globe</button>
          <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>Equal-area map</button>
        </div>
      </header>

      <section className="workspace" ref={workspace} aria-label="Explore Earth" onPointerUpCapture={logPointerRelease}>
        {view === "globe" ? (
          <PixelGlobe key={resetCount} onSelect={select} selected={selected} offset={offset} />
        ) : <EqualAreaMap onSelect={select} selected={selected} offset={offset} />}

        {!selected && <p className="globe-hint">
          {view === "globe" ? "Drag to rotate · Scroll or pinch to zoom · Select a pixel" : "Drag to pan · Scroll to zoom · Select a pixel"}
        </p>}

        {selected && (
          <aside className="info-panel" ref={panel} aria-label="Location information">
            <div className="panel-topline">
              <span>LOCATION</span>
              <button type="button" className="panel-close" onClick={() => setSelected(null)} aria-label="Close location details">×</button>
            </div>
            <div className="place-details">
              <h2 aria-live="polite">{title}</h2>
              {place?.displayName && place.displayName !== title && <p className="place-subtitle">{place.displayName}</p>}
              <div className="stat-grid">
                <div><span className="stat-label">LATITUDE</span><strong>{selected.lat.toFixed(4)}°</strong></div>
                <div><span className="stat-label">LONGITUDE</span><strong>{selected.lon.toFixed(4)}°</strong></div>
              </div>
              <div className="detail-row"><span>PIXEL ID</span><strong>{selected.id}</strong></div>
              <div className="detail-row"><span>AREA</span><strong>{CELL_AREA_KM2.toFixed(1)} km²</strong></div>
              {!complete && <p className="summary" role="status">Looking up this pixel…</p>}
              {result?.error && <p className="summary" role="status">Location details are temporarily unavailable.</p>}
              {place?.surface === "land" && (
                <>
                  <div className="detail-row"><span>COUNTRY</span><strong>{place.country || "—"}</strong></div>
                  <div className="detail-row"><span>REGION</span><strong>{place.region || "—"}</strong></div>
                  <div className="detail-row">
                    <span>{place.locality || !place.nearby ? "LOCALITY" : "NEARBY PLACE"}</span>
                    <strong>{place.locality || place.nearby || "—"}</strong>
                  </div>
                </>
              )}
              {place?.surface === "water" && (
                <p className="summary">The center of this pixel falls outside the land shown in the atlas’s global coastline data.</p>
              )}
              <div className="place-links">
                {wikipediaPlace && (
                  <a href={`https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(wikipediaQuery)}`}
                    target="_blank" rel="noreferrer">Find {wikipediaPlace} on Wikipedia ↗</a>
                )}
                <a href={`https://www.openstreetmap.org/?mlat=${selected.lat}&mlon=${selected.lon}#map=10/${selected.lat}/${selected.lon}`}
                  target="_blank" rel="noreferrer">Open this pixel on OpenStreetMap ↗</a>
              </div>
            </div>
          </aside>
        )}

        <details className="map-credits">
          <summary>Data credits</summary>
          <div>
            <p>{CELL_AREA_KM2.toFixed(1)} km² per pixel · About {(LAND_EQUIVALENT_CELLS / 1_000_000).toFixed(1)} million pixels by land area</p>
            <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
          </div>
        </details>
      </section>
    </main>
  );
}
