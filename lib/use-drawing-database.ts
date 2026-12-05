import { useCallback, useEffect, useRef, useState } from "react";
import type { DraftState, Drawing, PixelEntry } from "@/lib/drawing";
import type { PaintedPixels } from "@/lib/pixel-paint";

type DatabaseStatus = "loading" | "offline" | "ready" | "failed";
type DraftReply = DraftState | { enabled: false };

async function request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method, signal, cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The drawing could not be saved.");
  return result as T;
}

export function useDrawingDatabase(
  restore: (pixels: PixelEntry[]) => void,
  localPixels: () => PixelEntry[],
  loadMockDraft: () => void
) {
  const [status, setStatus] = useState<DatabaseStatus>("loading");
  const [mock, setMock] = useState(false);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [locked, setLocked] = useState<PaintedPixels>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const ready = useRef(false);
  const revision = useRef(0);
  const writing = useRef<Promise<void>>(Promise.resolve());
  const queuedDraft = useRef<PixelEntry[] | null>(null);
  const saving = useRef(false);
  const lockedRequest = useRef(0);

  const accept = useCallback((draft: DraftState) => {
    revision.current = draft.revision;
    setDrawing(draft.drawing);
  }, []);

  const refreshLocked = useCallback(async (signal?: AbortSignal) => {
    const generation = ++lockedRequest.current;
    try {
      const result = new Map<number, string>();
      let next: number | null = -1;
      while (next !== null) {
        const page: { pixels: PixelEntry[]; next: number | null } = await request(`/api/pixels?after=${next}`, "GET", undefined, signal);
        for (const [index, color] of page.pixels) result.set(index, color);
        next = page.next;
      }
      if (!signal?.aborted && lockedRequest.current === generation) setLocked(result);
    } catch {
      // Keep the last known confirmed colors. Reserving still checks the live database.
    }
  }, []);

  const save = useCallback((pixels: PixelEntry[]) => {
    if (!ready.current) return;
    queuedDraft.current = pixels;
    if (saving.current) return;
    saving.current = true;
    writing.current = writing.current.then(async () => {
      try {
        while (queuedDraft.current) {
          const next = queuedDraft.current;
          queuedDraft.current = null;
          accept(await request<DraftState>("/api/drawing", "PUT", { pixels: next, revision: revision.current }));
          setProblem("");
        }
      } catch (error) {
        queuedDraft.current = null;
        setProblem(error instanceof Error ? error.message : "The draft could not be saved to the database.");
      } finally {
        saving.current = false;
      }
    });
  }, [accept]);

  useEffect(() => {
    const controller = new AbortController();
    request<DraftReply>("/api/drawing", "GET", undefined, controller.signal).then((draft) => {
      if (controller.signal.aborted) return;
      if (!draft.enabled) {
        setStatus("offline");
        return;
      }
      if (draft.mock) loadMockDraft();
      setMock(Boolean(draft.mock));
      ready.current = true;
      accept(draft);
      if (draft.revision === 0) {
        const existing = localPixels();
        if (existing.length) save(existing);
      } else {
        restore(draft.pixels);
      }
      setStatus("ready");
      void refreshLocked(controller.signal);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setStatus("failed");
        setProblem("The drawing database is unavailable. Your edits are saved in this browser.");
      }
    });
    return () => controller.abort();
  }, [accept, loadMockDraft, localPixels, refreshLocked, restore, save]);

  useEffect(() => {
    if (status !== "ready") return;
    const controller = new AbortController();
    const tick = () => { void refreshLocked(controller.signal); };
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [refreshLocked, status]);

  useEffect(() => {
    if (drawing?.state !== "held" || busy) return;
    const controller = new AbortController();
    const tick = async () => {
      try {
        const draft = await request<DraftReply>("/api/drawing", "GET", undefined, controller.signal);
        if (controller.signal.aborted || !draft.enabled || draft.drawing?.id !== drawing.id || draft.drawing.state === "held") return;
        if (draft.drawing.state === "confirmed") {
          const paid = localPixels();
          setLocked((current) => new Map([...current, ...paid]));
          void refreshLocked();
        }
        accept(draft);
        restore(draft.pixels);
      } catch {
        // A failed poll leaves the current hold visible and can be retried.
      }
    };
    const timer = window.setInterval(() => { void tick(); }, 3000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [accept, busy, drawing, localPixels, refreshLocked, restore]);

  const changeHold = useCallback((action: "POST" | "DELETE" | "PATCH", value: PixelEntry[] | string) => {
    setBusy(true);
    setProblem("");
    writing.current = writing.current.then(async () => {
      try {
        const payload = typeof value === "string" ? { id: value } : { pixels: value, revision: revision.current };
        const draft = await request<DraftState>("/api/drawing/hold", action, payload);
        if (action === "PATCH" && draft.mock && draft.drawing?.state === "confirmed") {
          const painted = localPixels();
          setLocked((current) => new Map([...current, ...painted]));
          restore(draft.pixels);
          void refreshLocked();
        }
        accept(draft);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : "The hold could not be updated.");
        void refreshLocked();
      } finally {
        setBusy(false);
      }
    });
  }, [accept, localPixels, refreshLocked, restore]);

  return { status, mock, drawing, locked, busy, problem, save, changeHold };
}
