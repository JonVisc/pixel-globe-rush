"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { CloseButton } from "@/components/Button";
import EqualAreaMap from "@/components/EqualAreaMap";
import CopyPurchaseLink from "@/components/CopyPurchaseLink";
import PixelContentEditor from "@/components/PixelContentEditor";
import PlaceSearch from "@/components/PlaceSearch";
import BrandIdentity from "@/components/BrandIdentity";
import WelcomeDialog from "@/components/WelcomeDialog";
import SiteInfoLinks from "@/components/SiteInfoLinks";
import { BuyerAccountMenu } from "@/components/BuyerAccount";
import PaintTools, { DrawingReview } from "@/components/PaintTools";
import type { PaintTool } from "@/components/PaintTools";
import { useCameraTransition } from "@/lib/camera-transition";
import { CELL_AREA_KM2, LAND_EQUIVALENT_CELLS, pixelIndex } from "@/lib/pixel-grid";
import type { PixelCell } from "@/lib/pixel-grid";
import { paintShortcut } from "@/lib/paint-shortcut";
import { logPixelInteraction } from "@/lib/pixel-logging";
import { wikipediaLocalityLink } from "@/lib/place-info";
import type { PlaceInfo } from "@/lib/place-info";
import { formatPixelCount } from "@/lib/pixel-paint";
import type { BrushSize } from "@/lib/pixel-paint";
import { usePaintDraft } from "@/lib/use-paint-draft";
import { DRAFT_ACTIVITY_MINUTES, MAX_DRAWING_PIXELS } from "@/lib/drawing";
import type { PixelEntry } from "@/lib/drawing";
import type { OwnedPixelSelection } from "@/lib/pixel-content";
import { MAX_FRAMED_GLOBE_ANGLE, framePixelArea } from "@/lib/pixel-area";
import { ATLANTIC_CENTER } from "@/lib/atlantic-center";
import type { GlobeOrigin } from "@/lib/globe-origin";
import { nearbyPlacePixels } from "@/lib/place-search";
import { outlinePixels } from "@/lib/pixel-outline";
import type { PlaceSearchResult } from "@/lib/place-search";
import { atlanticWordmark } from "@/lib/atlantic-wordmark";
import { useDemoArt } from "@/lib/simulation/use-demo-art";

const PixelGlobe = dynamic(() => import("@/components/PixelGlobe"), {
  ssr: false,
  loading: () => <div className="globe-loading" role="status">Preparing the globe…</div>
});

type View = "globe" | "map";
type Lookup = { id: string; place?: PlaceInfo; error?: boolean };
const CENTER: [number, number] = [0, 0];
const WELCOME_STORAGE_KEY = "pixel-globe-rush:welcome-seen:v1";

function isEditingField(target: EventTarget | null) {
  return target instanceof HTMLElement &&
    (target.isContentEditable || target.closest("input, textarea, select, [role='textbox']") !== null);
}

export default function GlobeWorkspace({ sharedPixels, origin }: { sharedPixels?: PixelEntry[]; origin?: GlobeOrigin }) {
  const [view, setView] = useState<View>("globe");
  const [rotateGlobe, setRotateGlobe] = useState<boolean>();
  const [showWelcome, setShowWelcome] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [tour, setTour] = useState<GlobeOrigin[]>();
  const [showInventory, setShowInventory] = useState(false);
  const [selected, setSelected] = useState<PixelCell | null>(null);
  const [searchedPlace, setSearchedPlace] = useState<PlaceSearchResult | null>(null);
  const [searchReset, setSearchReset] = useState(0);
  const [dismissedPaintPrompt, setDismissedPaintPrompt] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [offset, setOffset] = useState(CENTER);
  const [resetCount, setResetCount] = useState(0);
  const [paintMode, setPaintMode] = useState(false);
  const [paintTool, setPaintTool] = useState<PaintTool>("brush");
  const [temporaryMove, setTemporaryMove] = useState(false);
  const spacePressed = useRef(false);
  const [brushSize, setBrushSize] = useState<BrushSize>(1);
  const [paintColor, setPaintColor] = useState("#ff8b38");
  const [reviewing, setReviewing] = useState(false);
  const [returnedFromStripe, setReturnedFromStripe] = useState(false);
  const [ownedLookup, setOwnedLookup] = useState<{ index: number; selection: OwnedPixelSelection | null; failed?: true } | null>(null);
  const [contentRevision, setContentRevision] = useState(0);
  const [contentEdit, setContentEdit] = useState<{ anchor: number; indices: number[] } | null>(null);
  const [showDemos, setShowDemos] = useState(true);
  const draft = usePaintDraft(paintTool === "eraser" ? null : paintColor, brushSize, {
    paintMode, previewEligibility: (showDemos && !sharedPixels) || (view === "globe" && selected !== null)
  });
  const { database, input, undo, redo } = draft;

  useEffect(() => {
    const startRotating = !sharedPixels && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRotateGlobe((current) => current ?? startRotating);
  }, [sharedPixels]);

  useEffect(() => {
    function toggleOverlay(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !event.shiftKey ||
        isEditingField(event.target)) return;
      const key = event.key.toLowerCase();
      const toggle = key === "i" ? setShowInventory : key === "t" ? setShowTour : undefined;
      if (!toggle) return;
      event.preventDefault();
      if (!event.repeat) toggle((visible) => !visible);
    }

    window.addEventListener("keydown", toggleOverlay);
    return () => window.removeEventListener("keydown", toggleOverlay);
  }, []);

  useEffect(() => {
    if (showTour && !tour) {
      void import("@/lib/globe-tour").then(({ tourPreview }) => setTour(tourPreview()));
    }
  }, [showTour, tour]);

  useEffect(() => {
    if (sharedPixels || new URLSearchParams(window.location.search).has("resume")) return;
    try {
      if (localStorage.getItem(WELCOME_STORAGE_KEY)) return;
    } catch {
      // The welcome dialog still works when storage is unavailable.
    }
    setShowWelcome(true);
  }, [sharedPixels]);

  function dismissWelcome() {
    setShowWelcome(false);
    try {
      localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      // Dismiss the dialog even if the browser cannot remember it.
    }
  }
  const editBlocked = database.status === "loading" || database.busy || database.draftLinkPending ||
    database.drawing?.state === "held" || database.drawing?.state === "securing";
  const activePaintTool = temporaryMove ? "move" : paintTool;
  const paintInput = paintMode && !editBlocked &&
    (activePaintTool === "eraser" || (activePaintTool === "brush" && draft.brushReady)) ? input : undefined;
  const draftNote = database.drawing?.state === "securing" ? "Open checkout to check the simulated payment status." : database.drawing?.state === "held" ?
    (database.mock ? "Mock checkout is open. Cancel it in the review to edit your draft." : "Release your previous reservation in the review to edit your draft.") :
    database.drawing?.state === "confirmed" && !draft.painted.size ? "Drawing confirmed. Your colors are locked." : database.problem || draft.eligibilityNote;
  const previewNote = database.status === "ready" ?
    `Others see a pale preview for ${DRAFT_ACTIVITY_MINUTES} minutes after each save. Pixels stay available.` : undefined;
  const paintNote = [database.mock && "Mock mode", draftNote, previewNote].filter(Boolean).join(" · ");
  const paintToggle = useRef<HTMLButtonElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const currentOffset = useRef(CENTER);
  const targetOffset = useRef(CENTER);
  const { start: animateOffset } = useCameraTransition();
  const showLocationDetails = selected !== null && !paintMode;
  const selectedId = selected?.id;
  const selectedIndex = selected ? pixelIndex(selected) : undefined;
  const selectedIsOwned = selectedIndex !== undefined && database.locked.has(selectedIndex);
  const showPixelLoadStatus = !database.ownershipLoaded && database.status !== "offline";
  const pixelLoadFailed = database.ownershipFailed || database.status === "failed";
  const contentResult = ownedLookup?.index === selectedIndex ? ownedLookup : null;
  const ownedSelection = contentResult?.selection ?? null;
  const ownedIndices = useMemo(() => new Set(ownedSelection ? [...ownedSelection.matching, ...ownedSelection.other] : []),
    [ownedSelection]);
  const purchase = useMemo(() => {
    if (!sharedPixels) return undefined;
    const indices = sharedPixels.map(([index]) => index);
    return { indices, outline: indices.length > 1 ? outlinePixels(indices) : undefined, frame: framePixelArea(indices) };
  }, [sharedPixels]);
  const searchArea = useMemo(() => {
    if (!searchedPlace) return undefined;
    const indices = nearbyPlacePixels(searchedPlace);
    return { indices, outline: outlinePixels(indices), frame: framePixelArea(indices) };
  }, [searchedPlace]);
  const focusArea = searchArea ?? purchase;
  const canShowDemos = !paintMode && !purchase && (database.ownershipLoaded || database.status === "offline");
  const demos = useDemoArt(draft.eligible, canShowDemos && showDemos, Boolean(selected || showWelcome));
  const demoControl = canShowDemos && draft.eligible && (
    <button type="button" className="demo-toggle" aria-pressed={showDemos}
      title={showDemos ? "Hide simulated artwork" : "Show simulated artwork"}
      onClick={() => setShowDemos((visible) => !visible)}>
      <span aria-hidden="true" />Demo artists
    </button>
  );
  const selectedIsDraft = selectedIndex !== undefined && database.previews.has(selectedIndex) &&
    !draft.visiblePaint.has(selectedIndex) && !purchase;
  const visiblePaint = useMemo(() => {
    const visible = new Map(draft.visiblePaint);
    for (const [index, color] of atlanticWordmark) if (!visible.has(index)) visible.set(index, color);
    if (!purchase) {
      for (const [index, color] of database.previews) if (!visible.has(index)) visible.set(index, color);
    }
    for (const [index, color] of sharedPixels ?? []) visible.set(index, color);
    return visible;
  }, [database.previews, draft.visiblePaint, purchase, sharedPixels]);
  const selectedDemo = selectedIndex !== undefined && !visiblePaint.has(selectedIndex) ?
    demos.find((tile) => tile.pixels.has(selectedIndex)) : undefined;
  const editingHere = contentEdit && contentEdit.anchor === selectedIndex && ownedSelection?.canEdit ? contentEdit : null;
  const highlights = useMemo(() => {
    const search = searchArea?.outline;
    if (!editingHere) {
      if (purchase) return { matching: purchase.indices, other: [], purchaseOutline: purchase.outline, search };
      return search ? { matching: ownedSelection?.matching ?? [], other: ownedSelection?.other ?? [], search } : ownedSelection ?? undefined;
    }
    const chosen = new Set(editingHere.indices);
    return { matching: editingHere.indices, other: [...ownedIndices].filter((index) => !chosen.has(index)), search };
  }, [editingHere, ownedIndices, ownedSelection, purchase, searchArea]);
  const showPaintPrompt = view === "globe" && !paintMode && !reviewing && !editBlocked && !selectedDemo &&
    selectedId !== dismissedPaintPrompt && selectedIndex !== undefined && draft.eligible?.[selectedIndex] === 1 &&
    (database.ownershipLoaded || database.status === "offline") && !database.locked.has(selectedIndex);
  const select = useCallback((cell: PixelCell) => {
    if (paintMode) return;
    if (editingHere) {
      const index = pixelIndex(cell);
      if (!ownedIndices.has(index)) return;
      setContentEdit((current) => {
        if (!current) return current;
        const included = current.indices.includes(index);
        if (!included && current.indices.length >= MAX_DRAWING_PIXELS) return current;
        const indices = included ? current.indices.filter((candidate) => candidate !== index) : [...current.indices, index];
        return { ...current, indices };
      });
      return;
    }
    logPixelInteraction(view, "pixel selected", { ...cell, repeated: cell.id === selectedId });
    if (selectedId !== cell.id) setDismissedPaintPrompt(null);
    setSelected((current) => current?.id === cell.id ? current : cell);
  }, [editingHere, ownedIndices, paintMode, selectedId, view]);

  useEffect(() => {
    if (selectedIndex === undefined || !selectedIsOwned) return;
    const controller = new AbortController();
    fetch(`/api/pixels/content?index=${selectedIndex}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Pixel content lookup failed.");
        const { selection } = await response.json() as { selection: OwnedPixelSelection | null };
        if (!controller.signal.aborted) setOwnedLookup({ index: selectedIndex, selection });
      }).catch(() => {
        if (!controller.signal.aborted) setOwnedLookup({ index: selectedIndex, selection: null, failed: true });
      });
    return () => controller.abort();
  }, [contentRevision, database.signedIn, selectedIndex, selectedIsOwned]);

  useEffect(() => {
    if (database.status !== "ready") return;
    const url = new URL(window.location.href);
    const resume = url.searchParams.get("resume");
    if ((resume === "stripe" || resume === "stripe_cancel") && database.stripeCheckout && database.drawing) {
      setReturnedFromStripe(resume === "stripe");
    } else if (resume !== "review" || !database.signedIn || (!draft.painted.size && !database.draftLinkPending)) {
      return;
    }
    url.searchParams.delete("resume");
    window.history.replaceState(window.history.state, "", url);
    setRotateGlobe(false);
    setPaintMode(true);
    setReviewing(true);
  }, [database.draftLinkPending, database.drawing, database.signedIn, database.status, database.stripeCheckout, draft.painted.size]);

  const { drawing: checkoutDrawing, busy: checkoutBusy, changeCheckout, stripeCheckout } = database;
  useEffect(() => {
    if (!returnedFromStripe || !reviewing || !stripeCheckout || checkoutBusy ||
        (checkoutDrawing?.state !== "checkout" && checkoutDrawing?.state !== "securing")) return;
    const timer = window.setTimeout(() => changeCheckout("PATCH", checkoutDrawing.id), 2500);
    return () => window.clearTimeout(timer);
  }, [changeCheckout, checkoutBusy, checkoutDrawing, returnedFromStripe, reviewing, stripeCheckout]);

  function enterPaintMode() {
    changePaintMode(true);
    workspace.current?.focus({ preventScroll: true });
  }

  function changePaintMode(active: boolean) {
    input.end();
    setContentEdit(null);
    if (active) setRotateGlobe(false);
    if (active && selected) setDismissedPaintPrompt(selected.id);
    setPaintMode(active);
  }

  const changePaintTool = useCallback((tool: PaintTool) => {
    input.end();
    setPaintTool(tool);
  }, [input]);

  useEffect(() => {
    function resetTemporaryMove() {
      if (!spacePressed.current) return;
      spacePressed.current = false;
      setTemporaryMove(false);
    }

    if (!paintMode || reviewing) {
      resetTemporaryMove();
      return;
    }

    function handleSpaceDown(event: KeyboardEvent) {
      if (event.defaultPrevented || paintShortcut(event) !== "temporary-move" || isEditingField(event.target)) return;
      const target = event.target;
      if (target instanceof Element && target.closest("button, summary, [role='button']")?.matches(":focus-visible")) return;

      event.preventDefault();
      if (event.repeat || spacePressed.current) return;
      input.end();
      spacePressed.current = true;
      setTemporaryMove(true);
    }

    function handleSpaceUp(event: KeyboardEvent) {
      if (event.key !== " " || !spacePressed.current) return;
      event.preventDefault();
      resetTemporaryMove();
    }

    function handlePaintShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || isEditingField(event.target)) return;
      const action = paintShortcut(event);
      if (!action || action === "temporary-move" || (editBlocked && action !== "move")) return;

      event.preventDefault();
      if (action === "undo") undo();
      else if (action === "redo") redo();
      else if (!event.repeat) changePaintTool(action);
    }

    function focusAfterToolClick(event: MouseEvent) {
      if (event.detail === 0 || !(event.target instanceof Element)) return;
      if (event.target.closest(".paint-segment button, .paint-swatches button, .map-tools button, .view-switch button")) {
        workspace.current?.focus({ preventScroll: true });
      }
    }

    // Capture Space before the map can use it to select a cell.
    window.addEventListener("keydown", handleSpaceDown, true);
    window.addEventListener("keyup", handleSpaceUp, true);
    window.addEventListener("blur", resetTemporaryMove);
    window.addEventListener("click", focusAfterToolClick);
    window.addEventListener("keydown", handlePaintShortcut);
    return () => {
      window.removeEventListener("keydown", handleSpaceDown, true);
      window.removeEventListener("keyup", handleSpaceUp, true);
      window.removeEventListener("blur", resetTemporaryMove);
      window.removeEventListener("click", focusAfterToolClick);
      window.removeEventListener("keydown", handlePaintShortcut);
    };
  }, [changePaintTool, editBlocked, input, paintMode, redo, reviewing, undo]);

  function logPointerRelease(event: PointerEvent<HTMLElement>) {
    if (process.env.NODE_ENV === "production") return;
    const stage = event.currentTarget.getBoundingClientRect();
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest(".workspace-sidebar, .map-tools, .map-credits, .paint-tools, .paint-prompt");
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

    if (!showLocationDetails || !stage || !details) {
      moveOffset(...CENTER);
      return;
    }

    function updateOffset() {
      if (!stage || !details) return;
      const viewBounds = stage.getBoundingClientRect();
      const panelBounds = details.getBoundingClientRect();
      const acrossWorkspace = Math.abs(panelBounds.left - viewBounds.left - (viewBounds.right - panelBounds.right)) < 1;
      const x = acrossWorkspace ? 0 : (panelBounds.left - viewBounds.right) / 2;
      const y = acrossWorkspace ? (panelBounds.bottom - viewBounds.top) / 2 : 0;
      moveOffset(x, y);
    }

    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(stage);
    observer.observe(details);
    return () => observer.disconnect();
  }, [animateOffset, showLocationDetails]);

  useEffect(() => {
    if (!showLocationDetails) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (editingHere) setContentEdit(null);
        else setSelected(null);
      }
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [editingHere, showLocationDetails]);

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
  const wikipedia = wikipediaLocalityLink(place);
  const complete = Boolean(result);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-identity">
          <h1 className="brand-heading">
            <Link className="brand" href="/" aria-label="Pixel Globe Rush home" onClick={(event) => {
              if (purchase || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              draft.input.end();
              setPaintMode(false);
              setReviewing(false);
              setView("globe");
              setSelected(null);
              setSearchedPlace(null);
              setContentEdit(null);
              setLookup(null);
              setResetCount((count) => count + 1);
            }}>
              <BrandIdentity />
            </Link>
          </h1>
          <SiteInfoLinks onShowWelcome={() => setShowWelcome(true)} />
        </div>
        <div className="topbar-tools">
          <BuyerAccountMenu />
          <button type="button" className="paint-toggle" ref={paintToggle} aria-pressed={paintMode}
            onClick={(event) => {
              changePaintMode(!paintMode);
              if (!paintMode && event.detail > 0) workspace.current?.focus({ preventScroll: true });
            }}>Paint</button>
          <div className="view-switch" role="group" aria-label="Earth view">
            <button type="button" aria-pressed={view === "globe"} onClick={() => { draft.input.end(); setView("globe"); }}>Globe</button>
            <button type="button" aria-pressed={view === "map"} onClick={() => {
              draft.input.end();
              setRotateGlobe(false);
              setView("map");
            }}>Equal-area map</button>
          </div>
        </div>
      </header>

      <section className="workspace" ref={workspace} tabIndex={-1} aria-label="Explore Earth" onPointerUpCapture={logPointerRelease}>
        {view === "globe" ? (
          <PixelGlobe key={resetCount} onSelect={select} selected={selected} offset={offset} painted={visiblePaint}
            demos={demos} demoControl={demoControl}
            tour={showTour ? tour : undefined} pixelOverview={database.pixelOverview} highlights={highlights} paintInput={paintInput} focusArea={focusArea} origin={rotateGlobe ? ATLANTIC_CENTER : origin}
            rotating={rotateGlobe === true && !paintMode && !showWelcome} onPauseRotation={() => setRotateGlobe(false)}
            onToggleRotation={paintMode ? undefined : () => setRotateGlobe((current) => !current)} />
        ) : <EqualAreaMap onSelect={select} selected={selected} offset={offset} painted={visiblePaint}
          demos={demos} demoControl={demoControl}
          tour={showTour ? tour : undefined} pixelOverview={database.pixelOverview} highlights={highlights} paintInput={paintInput} areaFrame={focusArea?.frame.map} />}

        <div className="workspace-sidebar" ref={panel}>
          <PlaceSearch key={searchReset} onChoose={(place) => {
            input.end();
            setRotateGlobe(false);
            setSelected(null);
            setContentEdit(null);
            setSearchedPlace({ ...place });
            workspace.current?.focus({ preventScroll: true });
          }} />
          {searchedPlace && <div className="place-search-area">
            <span role="status">Approximate area · {searchedPlace.label}</span>
            <CloseButton label="Clear search highlight" onClick={() => {
              setSearchedPlace(null);
              setSearchReset((current) => current + 1);
            }} />
          </div>}
          {!paintMode && selected && (
            <aside className="info-panel" aria-label="Location information">
              <div className="panel-topline">
                <span>LOCATION</span>
                <CloseButton label="Close location details" onClick={() => {
                  setContentEdit(null);
                  setSelected(null);
                }} />
              </div>
              <div className="place-details">
                <h2 aria-live="polite">{title}</h2>
                {place?.displayName && place.displayName !== title && <p className="place-subtitle">{place.displayName}</p>}
                <div className="stat-grid">
                  <div><span className="stat-label">LATITUDE</span><strong>{selected.lat.toFixed(4)}°</strong></div>
                  <div><span className="stat-label">LONGITUDE</span><strong>{selected.lon.toFixed(4)}°</strong></div>
                </div>
                <div className="detail-row"><span>PIXEL ID</span><strong>{selected.id}</strong></div>
                {selectedIsOwned && (
                  <div className="detail-row"><span>PAINT STATUS</span><strong>Owned</strong></div>
                )}
                {selectedIsDraft && (
                  <div className="detail-row"><span>PAINT STATUS</span><strong>Draft · Available</strong></div>
                )}
                {selectedDemo && (
                  <div className="demo-selection">
                    <p>{selectedDemo.art.site.trial ? "Demo sketch" : selectedDemo.art.site.format === "sign" ? "Demo ad" : "Demo art"} · {selectedDemo.art.name}{selectedDemo.art.site.trial && !selectedDemo.drawing ? " (unfinished)" : selectedDemo.progress < 1 ? " (in progress)" : ""}</p>
                    <p>This artwork is temporary. Paint here to make this spot yours.</p>
                    <button type="button" disabled={editBlocked} onClick={enterPaintMode}>Start painting</button>
                  </div>
                )}
                <div className="detail-row"><span>AREA</span><strong>{CELL_AREA_KM2.toFixed(1)} km²</strong></div>
                {contentResult?.failed && <p className="summary">Pixel content is temporarily unavailable.</p>}
                {ownedSelection && (
                  <section className="pixel-content" aria-label="Pixel content">
                    <ul className="pixel-highlight-key" aria-label="Highlights">
                      <li className="matching-pixels">{editingHere ? "Pixels selected for editing" :
                        purchase ? "Shared purchase" : ownedSelection.content ? "Pixels with matching content" : "Selected pixel"}</li>
                      {!!highlights?.other.length && <li className="other-owner-pixels">Other pixels by this owner</li>}
                    </ul>
                    {editingHere ? (
                      <PixelContentEditor selection={ownedSelection} indices={editingHere.indices}
                        onChoose={(indices) => setContentEdit({ ...editingHere, indices })}
                        onCancel={() => setContentEdit(null)}
                        onSaved={() => {
                          setContentEdit((current) => current?.anchor === editingHere.anchor ? null : current);
                          setContentRevision((revision) => revision + 1);
                        }} />
                    ) : (
                      <>
                        {!!ownedSelection.content?.statement && <p className="pixel-statement">{ownedSelection.content.statement}</p>}
                        {!!ownedSelection.content?.websiteUrl && (
                          <a className="pixel-website" href={ownedSelection.content.websiteUrl} target="_blank" rel="ugc sponsored noopener noreferrer">
                            {ownedSelection.content.websiteUrl} ↗
                          </a>
                        )}
                        {ownedSelection.canEdit && selectedIndex !== undefined && (
                          <div className="pixel-content-actions">
                            <button type="button" onClick={() => setContentEdit({ anchor: selectedIndex, indices: [selectedIndex] })}>
                              {ownedSelection.content ? "Edit content" : "Add content"}
                            </button>
                          </div>
                        )}
                        {ownedSelection.shareCode && <CopyPurchaseLink key={ownedSelection.shareCode} code={ownedSelection.shareCode} />}
                      </>
                    )}
                  </section>
                )}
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
                  {wikipedia && (
                    <a href={wikipedia.href}
                      target="_blank" rel="noreferrer">Find {wikipedia.name} on Wikipedia ↗</a>
                  )}
                  <a href={`https://www.openstreetmap.org/?mlat=${selected.lat}&mlon=${selected.lon}#map=10/${selected.lat}/${selected.lon}`}
                    target="_blank" rel="noreferrer">Open this pixel on OpenStreetMap ↗</a>
                  {place?.addressSource === "openstreetmap" && (
                    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Place names © OpenStreetMap contributors</a>
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>

        {paintMode && (
          <PaintTools tool={activePaintTool} setTool={changePaintTool} size={brushSize} setSize={setBrushSize}
            color={paintColor} setColor={setPaintColor} count={draft.painted.size} canUndo={draft.canUndo}
            undo={undo} canRedo={draft.canRedo} redo={redo} storageError={draft.storageError} onReview={() => setReviewing(true)}
            canReview={draft.painted.size > 0 || database.draftLinkPending || database.drawing?.state === "confirmed" || database.drawing?.state === "securing" || database.drawing?.state === "checkout"} editBlocked={editBlocked} note={paintNote}
            hasOverlap={database.hasOverlap && !reviewing} onClear={draft.clearSelection}
            onExit={() => {
              changePaintMode(false);
              paintToggle.current?.focus();
            }} />
        )}
        {reviewing && (
          <DrawingReview painted={draft.painted} drawing={database.drawing} ready={database.status === "ready"}
            prepareSignIn={database.requireSignIn ? draft.prepareSignIn : undefined}
            combineDrafts={database.draftLinkPending ? database.combineDrafts : undefined}
            busy={database.busy} problem={database.problem} startMockCheckout={draft.startMockCheckout} release={draft.releaseHold}
            simulation={database.simulatedCheckout ? (action, id, scenario) => {
              input.end();
              database.changeCheckout(action, id, scenario);
            } : undefined}
            stripeMode={database.stripeCheckout}
            stripe={database.stripeCheckout ? (action, id) => {
              input.end();
              setReturnedFromStripe(false);
              database.changeCheckout(action, id);
            } : undefined}
            hasOverlap={database.hasOverlap}
            mock={database.mock} confirmMock={draft.confirmMock}
            close={() => {
              setReturnedFromStripe(false);
              setReviewing(false);
            }} />
        )}

        {showWelcome && <WelcomeDialog onClose={dismissWelcome} />}
        {showPaintPrompt && (
          <dialog open className="drawing-review paint-prompt" aria-labelledby="paint-prompt-title">
            <div className="drawing-review-header">
              <h2 id="paint-prompt-title">Switch to Paint Mode?</h2>
              <CloseButton label="Close Paint Mode prompt" onClick={() => {
                setDismissedPaintPrompt(selectedId ?? null);
                workspace.current?.focus({ preventScroll: true });
              }} />
            </div>
            <div className="drawing-actions">
              <button type="button" className="paint-primary" onClick={enterPaintMode}>Switch to Paint Mode</button>
            </div>
          </dialog>
        )}

        {!paintMode && !selected && !searchedPlace && <p className="globe-hint">
          {purchase ? `Shared purchase · ${formatPixelCount(purchase.indices.length)}${
            view === "globe" && purchase.frame.globe.angle > MAX_FRAMED_GLOBE_ANGLE ? " · Use the equal-area map to see every pixel" : ""}` :
            view === "globe" ? "Drag to rotate · Scroll or pinch to zoom · Select a pixel" : "Drag to pan · Scroll to zoom · Select a pixel"}
          {!purchase && database.previews.size > 0 && <span className="map-key">Pale colors are active drafts. You can still paint these pixels.</span>}
          {demos.length > 0 && <span className="map-key">Demo artists are simulated. Select any demo ad or drawing to paint over it.</span>}
        </p>}

        {showPixelLoadStatus && <p className="pixel-load-status" role="status">
          {!pixelLoadFailed && <span className="pixel-load-spinner" aria-hidden="true" />}
          {pixelLoadFailed ? "Purchased pixels are temporarily unavailable." : "Loading purchased pixels…"}
        </p>}

        {showInventory && database.inventory && <p className="pixel-inventory" role="status" aria-label="Pixel inventory">
          <span><strong>{database.inventory.purchased.toLocaleString("en-US")}</strong> Purchased</span>
          <span><strong>{database.inventory.remaining.toLocaleString("en-US")}</strong> Remaining</span>
        </p>}

        <details className="map-credits">
          <summary>Data credits</summary>
          <div>
            <p>{CELL_AREA_KM2.toFixed(1)} km² per pixel · About {(LAND_EQUIVALENT_CELLS / 1_000_000).toFixed(1)} million pixels by land area</p>
            <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>
            <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
          </div>
        </details>
      </section>
    </main>
  );
}
