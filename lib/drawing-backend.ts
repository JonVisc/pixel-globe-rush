import { getDraft, getSharedPurchase, hasDraftOverlap, listConfirmedPixels, listDraftPreviews, releaseDrawing, saveDraft } from "@/lib/drawing-store";
import type { PixelEntry } from "@/lib/drawing";
import { createMockDrawingStore } from "@/lib/mock-drawing-store";
import { databasePool } from "@/lib/postgres";

// Share the mock between route modules in this dev-server process.
const runtime = globalThis as typeof globalThis & { pixelGlobeRushMock?: ReturnType<typeof createMockDrawingStore> };

export function mockDrawingEnabled() {
  return process.env.NODE_ENV === "development" && process.env.PIXEL_DRAWING_MOCK === "1";
}

export function mockDrawingBackend() {
  if (!mockDrawingEnabled()) return null;
  runtime.pixelGlobeRushMock ??= createMockDrawingStore();
  return runtime.pixelGlobeRushMock;
}

export function drawingBackend() {
  const mock = mockDrawingBackend();
  if (mock) return { ...mock, mock: true };
  const pool = databasePool();
  if (!pool) return null;
  return {
    mock: false,
    getDraft: (owner: string, subject?: string) => getDraft(pool, owner, subject),
    getSharedPurchase: (id: string) => getSharedPurchase(pool, id),
    listDraftPreviews: (owner: string) => listDraftPreviews(pool, owner),
    hasDraftOverlap: (owner: string, subject?: string) => hasDraftOverlap(pool, owner, subject),
    saveDraft: (owner: string, pixels: PixelEntry[], revision: number, subject?: string) => saveDraft(pool, owner, pixels, revision, subject),
    releaseDrawing: (owner: string, id: string, subject?: string) => releaseDrawing(pool, owner, id, subject),
    listConfirmedPixels: (after: number) => listConfirmedPixels(pool, after)
  };
}
