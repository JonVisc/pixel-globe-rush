import { isPixelIndex } from "@/lib/pixel-grid";
import { isPixelColor } from "@/lib/pixel-paint";

export const MAX_DRAWING_PIXELS = 10_000;
export const HOLD_MINUTES = 15;
export const PREVIEW_PIXEL_LIMIT = 25_000;
export const DRAFT_ACTIVITY_MINUTES = 30;
export const CONFIRMED_PAGE_SIZE = 5000;

export type PixelEntry = [index: number, color: string];
export type Drawing = {
  id: string;
  state: "held" | "released" | "expired" | "confirmed" | "checkout" | "securing";
  expiresAt: string | null;
  amountCents: number;
  count: number;
};

export type DraftState = {
  enabled: true;
  mock?: true;
  simulatedCheckout?: true;
  stripeCheckout?: "sandbox" | "live" | "paused";
  requireSignIn?: true;
  account?: { publicId: string };
  draftLinkPending?: true;
  pixels: PixelEntry[];
  revision: number;
  drawing: Drawing | null;
};

export function parseDrawingPixels(value: unknown): PixelEntry[] | null {
  if (!Array.isArray(value) || value.length > MAX_DRAWING_PIXELS) return null;
  const entries = new Map<number, string>();
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const [index, color] = entry;
    if (!isPixelIndex(index) || entries.has(index) || !isPixelColor(color)) return null;
    entries.set(index, color.toLowerCase());
  }
  return [...entries].sort(([a], [b]) => a - b);
}
