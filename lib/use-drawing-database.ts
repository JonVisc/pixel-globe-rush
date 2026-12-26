import { useCallback, useEffect, useRef, useState } from "react";
import type { DraftState, Drawing, PixelEntry } from "@/lib/drawing";
import type { PaintedPixels } from "@/lib/pixel-paint";
import type { Simulation } from "@/lib/simulated-payments";
import { loadPixelFeed } from "@/lib/pixel-feed";
import type { PixelInventory } from "@/lib/pixel-feed";

type DatabaseStatus = "loading" | "offline" | "ready" | "failed";
type DraftReply = DraftState | { enabled: false } | { enabled: true; linkRequired: true };
const checkoutProblems: Record<string, string> = {
  unavailable_pixels: "Another buyer secured some of these pixels. No payment was captured and your draft is saved.",
  stale_draft: "The draft changed during checkout. Your edits are saved. Review it again to continue.",
  payment_declined: "The payment was declined. Your draft is saved."
};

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

function watchDraftActivity<T>(path: string, update: (value: T | undefined) => void) {
  const controller = new AbortController();
  let checking = false;
  async function check() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const result = await request<T>(path, "GET", undefined, controller.signal);
      if (!controller.signal.aborted) update(result);
    } catch {
      if (!controller.signal.aborted) update(undefined);
    } finally {
      checking = false;
    }
  }
  void check();
  const timer = window.setInterval(check, 15_000);
  window.addEventListener("focus", check);
  return () => {
    controller.abort();
    window.clearInterval(timer);
    window.removeEventListener("focus", check);
  };
}

export function useDrawingDatabase(
  restore: (pixels: PixelEntry[]) => void,
  localPixels: () => PixelEntry[],
  loadMockDraft: () => void,
  selectAccountStorage: (publicId: string, linked: boolean) => void,
  watchOverlap: boolean
) {
  const [status, setStatus] = useState<DatabaseStatus>("loading");
  const [mock, setMock] = useState(false);
  const [simulatedCheckout, setSimulatedCheckout] = useState(false);
  const [stripeCheckout, setStripeCheckout] = useState<DraftState["stripeCheckout"]>();
  const [requireSignIn, setRequireSignIn] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [draftLinkPending, setDraftLinkPending] = useState(false);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [locked, setLocked] = useState<PaintedPixels>(() => new Map());
  const [ownershipLoaded, setOwnershipLoaded] = useState(false);
  const [ownershipFailed, setOwnershipFailed] = useState(false);
  const [inventory, setInventory] = useState<PixelInventory>();
  const [pixelOverview, setPixelOverview] = useState<Uint8Array>();
  const [draftRevision, setDraftRevision] = useState(0);
  const [previews, setPreviews] = useState<PaintedPixels>(() => new Map());
  const [overlap, setOverlap] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const ready = useRef(false);
  const revision = useRef(0);
  const writing = useRef<Promise<void>>(Promise.resolve());
  const queuedDraft = useRef<PixelEntry[] | null>(null);
  const saving = useRef(false);
  const saveFailed = useRef(false);
  const lockedRequest = useRef(0);
  const pixelBands = useRef<Awaited<ReturnType<typeof loadPixelFeed>>["bands"]>([]);
  const checkoutRequestId = useRef<string | undefined>(undefined);

  const accept = useCallback((draft: DraftState) => {
    revision.current = draft.revision;
    setDraftRevision(draft.revision);
    setDrawing(draft.drawing);
  }, []);

  const refreshLocked = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    const generation = ++lockedRequest.current;
    setOwnershipFailed(false);
    try {
      const result = await loadPixelFeed(pixelBands.current, signal, pixelBands.current.length ? undefined : (overview) => {
        if (!signal?.aborted && lockedRequest.current === generation) setPixelOverview(overview);
      }, (counts) => {
        if (!signal?.aborted && lockedRequest.current === generation) setInventory(counts);
      });
      if (!signal?.aborted && lockedRequest.current === generation) {
        pixelBands.current = result.bands;
        if (!result.unchanged) setLocked(result.pixels);
        setOwnershipLoaded(true);
        setPixelOverview(undefined);
      }
    } catch {
      if (!signal?.aborted && lockedRequest.current === generation) setOwnershipFailed(true);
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
          saveFailed.current = false;
          setProblem("");
        }
      } catch (error) {
        saveFailed.current = true;
        queuedDraft.current = null;
        setProblem(error instanceof Error ? error.message : "The draft could not be saved to the database.");
      } finally {
        saving.current = false;
      }
    });
  }, [accept]);

  const flush = useCallback(async () => {
    await writing.current;
    return !saveFailed.current;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let linking = false;
    request<DraftReply>("/api/drawing", "GET", undefined, controller.signal).then(async (reply) => {
      if (controller.signal.aborted) return;
      if (!reply.enabled) {
        setStatus("offline");
        return;
      }
      linking = "linkRequired" in reply;
      const draft = "linkRequired" in reply
        ? await request<DraftState>("/api/drawing", "POST", {}, controller.signal)
        : reply;
      if (controller.signal.aborted) return;
      if (draft.mock) loadMockDraft();
      if (draft.account) selectAccountStorage(draft.account.publicId, linking && !draft.draftLinkPending);
      setDraftLinkPending(Boolean(draft.draftLinkPending));
      setMock(Boolean(draft.mock));
      setSimulatedCheckout(Boolean(draft.simulatedCheckout));
      setStripeCheckout(draft.stripeCheckout);
      setRequireSignIn(Boolean(draft.requireSignIn));
      setSignedIn(Boolean(draft.account));
      ready.current = true;
      accept(draft);
      if (draft.revision === 0 && !draft.account) {
        const existing = localPixels();
        if (existing.length) save(existing);
      } else {
        restore(draft.pixels);
      }
      setStatus("ready");
      void refreshLocked(controller.signal);
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setStatus("failed");
        setProblem(linking && error instanceof Error ? error.message :
          "The drawing database is unavailable. Your edits are saved in this browser.");
      }
    });
    return () => controller.abort();
  }, [accept, loadMockDraft, localPixels, refreshLocked, restore, save, selectAccountStorage]);

  const combineDrafts = useCallback(async () => {
    setBusy(true);
    setProblem("");
    try {
      const draft = await request<DraftState>("/api/drawing", "POST", {});
      if (draft.account) selectAccountStorage(draft.account.publicId, !draft.draftLinkPending);
      setDraftLinkPending(Boolean(draft.draftLinkPending));
      accept(draft);
      restore(draft.pixels);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The drafts could not be combined.");
    } finally {
      setBusy(false);
    }
  }, [accept, restore, selectAccountStorage]);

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
    if (status !== "ready") return;
    return watchDraftActivity<{ pixels: PixelEntry[] }>("/api/drawing/previews", (result) => {
      const entries = result?.pixels ?? [];
      setPreviews((current) => current.size === entries.length && entries.every(([index, color]) => current.get(index) === color)
        ? current : new Map(entries));
    });
  }, [status]);

  useEffect(() => {
    if (!watchOverlap || status !== "ready" || !draftRevision) {
      setOverlap(false);
      return;
    }
    return watchDraftActivity<{ overlap: boolean }>("/api/drawing/overlap", (result) => setOverlap(Boolean(result?.overlap)));
  }, [draftRevision, status, watchOverlap]);

  useEffect(() => {
    if (drawing?.state !== "held" || busy) return;
    const controller = new AbortController();
    const tick = async () => {
      try {
        const draft = await request<DraftReply>("/api/drawing", "GET", undefined, controller.signal);
        if (controller.signal.aborted || !draft.enabled || "linkRequired" in draft ||
            draft.drawing?.id !== drawing.id || draft.drawing.state === "held") return;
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

  const changeCheckout = useCallback((action: "POST" | "PATCH" | "DELETE", id?: string, scenario?: Simulation) => {
    setBusy(true);
    setProblem("");
    writing.current = writing.current.then(async () => {
      try {
        if (action === "POST" && saveFailed.current) throw new Error("Save your draft before checking out.");
        const payload = action === "POST" ? { id: checkoutRequestId.current ??= crypto.randomUUID(), revision: revision.current } : { id, scenario };
        const endpoint = stripeCheckout ? "/api/drawing/stripe-checkout" : "/api/drawing/simulated-checkout";
        const result = await request<{ draft: DraftState; failure?: string; url?: string }>(endpoint, action, payload);
        checkoutRequestId.current = undefined;
        accept(result.draft);
        if (result.draft.drawing?.state === "confirmed") restore(result.draft.pixels);
        if (result.failure) setProblem(checkoutProblems[result.failure] ?? "");
        if (result.url) window.location.assign(result.url);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : "The checkout could not be updated.");
        // The request may have committed before the connection closed.
        try {
          const latest = await request<DraftReply>("/api/drawing");
          if (latest.enabled && !("linkRequired" in latest) && latest.drawing) {
            accept(latest);
            if (latest.drawing.state === "confirmed") restore(latest.pixels);
          }
        } catch {
          // Keep the current drawing visible for a retry.
        }
      } finally {
        void refreshLocked();
        setBusy(false);
      }
    });
  }, [accept, refreshLocked, restore, stripeCheckout]);

  return {
    status, mock, simulatedCheckout, stripeCheckout, requireSignIn, signedIn, drawing, locked, previews, ownershipLoaded, ownershipFailed, inventory, pixelOverview,
    busy, problem, save, flush, changeHold, changeCheckout, draftLinkPending, combineDrafts,
    hasOverlap: watchOverlap && overlap
  };
}
