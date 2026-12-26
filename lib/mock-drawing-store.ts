import { randomUUID } from "node:crypto";
import { CONFIRMED_PAGE_SIZE, DRAFT_ACTIVITY_MINUTES, HOLD_MINUTES, PREVIEW_PIXEL_LIMIT } from "@/lib/drawing";
import type { DraftState, Drawing, PixelEntry } from "@/lib/drawing";
import { activeHoldError, DrawingError, expectRevision } from "@/lib/drawing-errors";
import { COLUMNS } from "@/lib/pixel-grid";
import { PIXEL_PRICE_CENTS } from "@/lib/pixel-paint";
import type { OwnedPixelSelection, PixelContent } from "@/lib/pixel-content";
import { purchaseShareCode } from "@/lib/purchase-share";
import type { SharedPurchase } from "@/lib/purchase-share";

// A small sample of already-owned cells near the globe's opening viewpoint.
const SAMPLE_ORIGIN = { column: 1482, row: 387 };
const SAMPLE_COLORS = [
  [null, "#f9da65", "#f9da65"],
  ["#63c9f4", "#63c9f4", null],
  [null, "#ab8cff", null]
] as const;

type Draft = Pick<DraftState, "pixels" | "revision"> & { updatedAt: number };
type Reservation = { drawing: Drawing; pixels: PixelEntry[] };
type OwnedPixel = { color: string; owner: string; content: PixelContent | null; drawingId?: string };

export function createMockDrawingStore(now = Date.now) {
  const drafts = new Map<string, Draft>();
  const reservations = new Map<string, Reservation>();
  const purchases = new Map<string, number[]>();
  const held = new Map<number, Drawing>();
  const owned = new Map<number, OwnedPixel>();
  const publicIds = new Map<string, string>();

  SAMPLE_COLORS.forEach((row, dy) => row.forEach((color, dx) => {
    if (color) {
      const owner = dy === 2 ? "mock-gallery" : "mock-coast";
      const statement = dy === 0 ? "A view of the Senegal coast" : dy === 1 ? "Atlantic neighbors" : "";
      owned.set((SAMPLE_ORIGIN.row + dy) * COLUMNS + SAMPLE_ORIGIN.column + dx, {
        color, owner, content: statement ? { statement, websiteUrl: "" } : null
      });
    }
  }));

  function isHeld(drawing: Drawing) {
    return drawing.state === "held" && drawing.expiresAt !== null && Date.parse(drawing.expiresAt) > now();
  }

  function getDraft(owner: string): DraftState {
    const { pixels, revision } = drafts.get(owner) ?? { pixels: [], revision: 0 };
    const drawing = reservations.get(owner)?.drawing;
    return {
      enabled: true, mock: true, pixels, revision,
      drawing: drawing ? { ...drawing, state: drawing.state === "held" && !isHeld(drawing) ? "expired" : drawing.state } : null
    };
  }

  function writeDraft(owner: string, pixels: PixelEntry[], revision: number) {
    drafts.set(owner, { pixels, revision: revision + 1, updatedAt: now() });
    return getDraft(owner);
  }

  function holdFor(owner: string, id: string) {
    const reservation = reservations.get(owner);
    if (reservation?.drawing.id !== id) throw new DrawingError(404, "hold_not_found", "This hold was not found.");
    return reservation;
  }

  function releasePixels(reservation: Reservation) {
    for (const [index] of reservation.pixels) {
      if (held.get(index) === reservation.drawing) held.delete(index);
    }
  }

  return {
    getDraft,
    getSharedPurchase(id: string): SharedPurchase | null {
      const indices = purchases.get(id);
      if (!indices?.length) return null;
      const groups = new Map<string, { content: PixelContent; count: number }>();
      const pixels = indices.map((index): PixelEntry => {
        const { color, content } = owned.get(index)!;
        if (content) {
          const key = JSON.stringify([content.statement, content.websiteUrl]);
          const group = groups.get(key);
          if (group) group.count++;
          else groups.set(key, { content, count: 1 });
        }
        return [index, color];
      });
      const [featured] = [...groups.values()].sort((a, b) =>
        Number(Boolean(b.content.statement)) - Number(Boolean(a.content.statement)) || b.count - a.count);
      return { pixels, content: featured?.content ?? null };
    },
    listDraftPreviews(owner: string) {
      const since = now() - DRAFT_ACTIVITY_MINUTES * 60_000;
      const recent = [...drafts].filter(([id, draft]) => id !== owner && draft.updatedAt >= since)
        .sort(([a, first], [b, second]) => second.updatedAt - first.updatedAt || a.localeCompare(b));
      const entries: PixelEntry[] = [];
      for (const [, draft] of recent) {
        entries.push(...draft.pixels.slice(0, PREVIEW_PIXEL_LIMIT - entries.length));
        if (entries.length === PREVIEW_PIXEL_LIMIT) break;
      }
      return entries.filter(([index]) => !owned.has(index));
    },
    hasDraftOverlap(owner: string) {
      const draft = drafts.get(owner);
      if (!draft?.pixels.length) return false;
      const requested = new Set(draft.pixels.filter(([index]) => !owned.has(index)).map(([index]) => index));
      if (!requested.size) return false;
      const activeSince = now() - DRAFT_ACTIVITY_MINUTES * 60_000;
      for (const [other, candidate] of drafts) {
        if (other !== owner && candidate.updatedAt >= activeSince &&
            candidate.pixels.some(([index]) => requested.has(index))) return true;
      }
      return false;
    },
    saveDraft(owner: string, pixels: PixelEntry[], revision: number) {
      const current = getDraft(owner);
      expectRevision(current, revision);
      if (current.drawing?.state === "held") throw activeHoldError();
      return writeDraft(owner, pixels, revision);
    },
    holdDrawing(owner: string, pixels: PixelEntry[], revision: number) {
      if (!pixels.length) throw new DrawingError(400, "empty_drawing", "Paint at least one pixel before placing a hold.");
      const current = getDraft(owner);
      if (current.drawing?.state === "held") {
        if (JSON.stringify(current.pixels) !== JSON.stringify(pixels)) throw activeHoldError();
        return current;
      }

      expectRevision(current, revision);
      const conflicts = pixels.flatMap(([index]) => {
        const reservation = held.get(index);
        return owned.has(index) || (reservation && isHeld(reservation)) ? [index] : [];
      });
      if (conflicts.length) {
        throw new DrawingError(409, "unavailable_pixels", "Some pixels are held or already owned. No pixels were reserved.", conflicts);
      }

      const previous = reservations.get(owner);
      if (previous) releasePixels(previous);
      const drawing: Drawing = {
        id: randomUUID(), state: "held", expiresAt: new Date(now() + HOLD_MINUTES * 60_000).toISOString(),
        amountCents: pixels.length * PIXEL_PRICE_CENTS, count: pixels.length
      };
      reservations.set(owner, { drawing, pixels });
      for (const [index] of pixels) held.set(index, drawing);
      return writeDraft(owner, pixels, revision);
    },
    releaseDrawing(owner: string, id: string) {
      const reservation = holdFor(owner, id);
      if (reservation.drawing.state === "confirmed") throw new DrawingError(409, "confirmed", "Confirmed pixels are locked in this mock session.");
      releasePixels(reservation);
      reservation.drawing.state = "released";
      return getDraft(owner);
    },
    confirmMockDrawing(owner: string, id: string) {
      const reservation = holdFor(owner, id);
      if (reservation.drawing.state === "confirmed") return getDraft(owner);
      if (!isHeld(reservation.drawing)) throw new DrawingError(409, "inactive_hold", "This drawing no longer has an active hold.");
      releasePixels(reservation);
      for (const [index, color] of reservation.pixels) owned.set(index, { color, owner, content: null, drawingId: id });
      purchases.set(id, reservation.pixels.map(([index]) => index).sort((a, b) => a - b));
      reservation.drawing.state = "confirmed";
      return writeDraft(owner, [], getDraft(owner).revision);
    },
    listConfirmedPixels(after: number) {
      const results = [...owned].filter(([index]) => index > after).sort(([a], [b]) => a - b);
      const pixels = results.slice(0, CONFIRMED_PAGE_SIZE).map(([index, pixel]): PixelEntry => [index, pixel.color]);
      return { pixels, next: results.length > CONFIRMED_PAGE_SIZE ? pixels[pixels.length - 1][0] : null };
    },
    getOwnedPixelSelection(index: number, viewer?: string): OwnedPixelSelection | null {
      const pixel = owned.get(index);
      if (!pixel) return null;
      let ownerPublicId = publicIds.get(pixel.owner);
      if (!ownerPublicId) {
        ownerPublicId = randomUUID();
        publicIds.set(pixel.owner, ownerPublicId);
      }
      const matching: number[] = [];
      const other: number[] = [];
      for (const [candidate, record] of owned) {
        if (record.owner !== pixel.owner) continue;
        const matches = pixel.content && record.content?.statement === pixel.content.statement &&
          record.content?.websiteUrl === pixel.content.websiteUrl;
        (candidate === index || matches ? matching : other).push(candidate);
      }
      matching.sort((a, b) => a - b);
      other.sort((a, b) => a - b);
      const canEdit = viewer === pixel.owner;
      const shareCode = canEdit && pixel.drawingId ? purchaseShareCode(pixel.drawingId) : undefined;
      return { ownerPublicId, content: pixel.content, matching, other, canEdit, ...(shareCode ? { shareCode } : {}) };
    },
    editOwnedPixelContent(owner: string, indices: number[], content: PixelContent | null) {
      if (!indices.every((index) => owned.get(index)?.owner === owner)) {
        throw new DrawingError(403, "pixel_not_owned", "You can edit content only on pixels you own.");
      }
      for (const index of indices) owned.get(index)!.content = content;
    }
  };
}
