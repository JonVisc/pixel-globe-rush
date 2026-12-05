import { getDraft, holdDrawing, listConfirmedPixels, releaseDrawing, saveDraft } from "@/lib/drawing-store";
import type { PixelEntry } from "@/lib/drawing";
import { createMockDrawingStore } from "@/lib/mock-drawing-store";
import { databasePool } from "@/lib/postgres";

// Share the mock between route modules in this dev-server process.
const runtime = globalThis as typeof globalThis & { pixelEarthMock?: ReturnType<typeof createMockDrawingStore> };

export function mockDrawingEnabled() {
  return process.env.NODE_ENV === "development" && process.env.PIXEL_DRAWING_MOCK === "1";
}

export function mockDrawingBackend() {
  if (!mockDrawingEnabled()) return null;
  runtime.pixelEarthMock ??= createMockDrawingStore();
  return runtime.pixelEarthMock;
}

export function drawingBackend() {
  const mock = mockDrawingBackend();
  if (mock) return { ...mock, mock: true };
  const pool = databasePool();
  if (!pool) return null;
  return {
    mock: false,
    getDraft: (owner: string) => getDraft(pool, owner),
    saveDraft: (owner: string, pixels: PixelEntry[], revision: number) => saveDraft(pool, owner, pixels, revision),
    holdDrawing: (owner: string, pixels: PixelEntry[], revision: number) => holdDrawing(pool, owner, pixels, revision),
    releaseDrawing: (owner: string, id: string) => releaseDrawing(pool, owner, id),
    listConfirmedPixels: (after: number) => listConfirmedPixels(pool, after)
  };
}
