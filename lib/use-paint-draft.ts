import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadLand } from "@/lib/land";
import { createPaintEligibility } from "@/lib/paint-eligibility";
import type { PixelCell } from "@/lib/pixel-grid";
import { createPaintHistory } from "@/lib/paint-history";
import type { PaintChanges } from "@/lib/paint-history";
import { paintStroke, readPaintDraft } from "@/lib/pixel-paint";
import type { BrushSize, PaintInput, PaintedPixels } from "@/lib/pixel-paint";
import type { PixelEntry } from "@/lib/drawing";
import { MAX_DRAWING_PIXELS } from "@/lib/drawing";
import { useDrawingDatabase } from "@/lib/use-drawing-database";

const STORAGE_KEY = "pixel-globe-rush:paint-draft:v1";
const MOCK_STORAGE_KEY = "pixel-globe-rush:mock-paint-draft:v1";
type Stroke = { last: PixelCell | null; changes: PaintChanges; color: string | null; size: BrushSize };
let eligibilityRequest: Promise<Uint8Array> | undefined;

export function usePaintDraft(color: string | null, size: BrushSize, { paintMode, previewEligibility }: {
  paintMode: boolean;
  previewEligibility: boolean;
}) {
  const storageKey = useRef(STORAGE_KEY);
  const current = useRef(new Map<number, string>());
  const active = useRef<Stroke | null>(null);
  const [history] = useState(createPaintHistory);
  const frame = useRef<number | undefined>(undefined);
  const [painted, setPainted] = useState<PaintedPixels>(current.current);
  const [availability, setAvailability] = useState(history.available);
  const [storageError, setStorageError] = useState(false);
  const [eligible, setEligible] = useState<Uint8Array | null>();
  const [skippedWater, setSkippedWater] = useState(false);
  const needsEligibility = paintMode || previewEligibility;

  useEffect(() => {
    if (!needsEligibility) return;
    let active = true;
    eligibilityRequest ??= loadLand().then(createPaintEligibility).catch((error) => {
      eligibilityRequest = undefined;
      throw error;
    });
    eligibilityRequest.then((mask) => {
      if (active) setEligible(mask);
    }).catch(() => {
      if (active) setEligible(null);
    });
    return () => { active = false; };
  }, [needsEligibility]);

  useEffect(() => {
    try {
      current.current = readPaintDraft(window.localStorage.getItem(STORAGE_KEY));
      setPainted(new Map(current.current));
    } catch {
      setStorageError(true);
    }
    return () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
    };
  }, []);

  const saveLocal = useCallback(() => {
    try {
      window.localStorage.setItem(storageKey.current, JSON.stringify([...current.current]));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, []);

  const publish = useCallback(() => {
    if (frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      setPainted(new Map(current.current));
    });
  }, []);

  const readLocal = useCallback((): PixelEntry[] => [...current.current], []);
  const restore = useCallback((pixels: PixelEntry[]) => {
    current.current = new Map(pixels);
    active.current = null;
    history.clear();
    setAvailability(history.available());
    setPainted(new Map(current.current));
    saveLocal();
  }, [history, saveLocal]);
  const loadMockDraft = useCallback(() => {
    storageKey.current = MOCK_STORAGE_KEY;
    current.current = new Map();
    try {
      current.current = readPaintDraft(window.localStorage.getItem(MOCK_STORAGE_KEY));
    } catch {
      setStorageError(true);
    }
    setPainted(new Map(current.current));
  }, []);
  const selectAccountStorage = useCallback((publicId: string, linked: boolean) => {
    storageKey.current = `${STORAGE_KEY}:account:${publicId}`;
    if (!linked) return;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      setStorageError(true);
    }
  }, []);
  const database = useDrawingDatabase(restore, readLocal, loadMockDraft, selectAccountStorage, paintMode && painted.size > 0);
  const { save: saveDatabase, locked } = database;
  const save = useCallback(() => {
    saveLocal();
    saveDatabase(readLocal());
  }, [readLocal, saveDatabase, saveLocal]);

  const input = useMemo<PaintInput>(() => {
    function move(cell: PixelCell | null) {
      const stroke = active.current;
      if (!stroke) return;
      if (cell) {
        let skipped = false;
        for (const index of paintStroke(stroke.last ?? cell, cell, stroke.size)) {
          if (locked.has(index)) continue;
          if (stroke.color !== null && !eligible?.[index]) {
            skipped = true;
            continue;
          }
          const previous = current.current.get(index);
          if (previous === undefined && stroke.color !== null && current.current.size >= MAX_DRAWING_PIXELS) continue;
          if (previous === (stroke.color ?? undefined)) continue;
          if (!stroke.changes.has(index)) stroke.changes.set(index, previous);
          if (stroke.color === null) current.current.delete(index);
          else current.current.set(index, stroke.color);
          publish();
        }
        if (skipped) setSkippedWater(true);
      }
      stroke.last = cell;
    }

    function end() {
      const stroke = active.current;
      active.current = null;
      if (!stroke?.changes.size) return;
      history.record(stroke.changes);
      setAvailability(history.available());
      save();
    }

    return {
      begin(cell) {
        end();
        setSkippedWater(false);
        active.current = { last: null, changes: new Map(), color, size };
        move(cell);
      },
      move,
      end
    };
  }, [color, eligible, history, locked, publish, save, size]);

  const moveInHistory = useCallback((direction: "undo" | "redo") => {
    input.end();
    const changed = history[direction](current.current, locked);
    setAvailability(history.available());
    if (changed) {
      publish();
      save();
    }
  }, [history, input, locked, publish, save]);

  const undo = useCallback(() => moveInHistory("undo"), [moveInHistory]);
  const redo = useCallback(() => moveInHistory("redo"), [moveInHistory]);

  function clearSelection() {
    input.end();
    if (!current.current.size) return;
    history.record(new Map(current.current));
    current.current.clear();
    setAvailability(history.available());
    setSkippedWater(false);
    publish();
    save();
  }

  function startMockCheckout() {
    input.end();
    database.changeHold("POST", readLocal());
  }

  function prepareSignIn() {
    input.end();
    database.save(readLocal());
    return database.flush();
  }

  function releaseHold() {
    if (database.drawing) database.changeHold("DELETE", database.drawing.id);
  }

  function confirmMock() {
    if (database.mock && database.drawing) database.changeHold("PATCH", database.drawing.id);
  }

  const visiblePaint = useMemo(() => {
    if (!locked.size) return painted;
    if (!painted.size) return locked;
    const visible = new Map(locked);
    for (const [index, color] of painted) if (!visible.has(index)) visible.set(index, color);
    return visible;
  }, [locked, painted]);

  const eligibilityNote = eligible === null ? "Paint eligibility could not load. Reopen Paint to retry." :
    !eligible ? "Loading paint eligibility…" :
    skippedWater && color !== null ? "Paint is available on land and its immediate neighbors." : undefined;

  return {
    painted, visiblePaint, input, ...availability, undo, redo, clearSelection, storageError, database, startMockCheckout, releaseHold, confirmMock,
    brushReady: Boolean(eligible), eligible, eligibilityNote, prepareSignIn
  };
}
