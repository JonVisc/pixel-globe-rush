import type { NextRequest } from "next/server";
import { drawingBackend } from "@/lib/drawing-backend";
import { drawingFailure, drawingReply } from "@/lib/drawing-http";
import { drawingSession, signedInSubject } from "@/lib/drawing-session";
import { pixelRgb } from "@/lib/pixel-paint";
import { loadServerPaintEligibility } from "@/lib/server-paint-eligibility";

export const runtime = "nodejs";

function previewColor(color: string) {
  const channels = pixelRgb(color).map((value) => Math.round(value * 0.4 + 255 * 0.6));
  return "#" + channels.map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function GET(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return drawingReply({ pixels: [] });
  try {
    const subject = await signedInSubject(backend.mock);
    const { owner } = await drawingSession(request, backend.mock, subject);
    const entries = await backend.listDraftPreviews(owner);
    if (!entries.length) return drawingReply({ pixels: [] });
    const eligible = await loadServerPaintEligibility();
    const pixels = new Map<number, string>();
    // Newest saved color wins. Never expose original colors, draft boundaries or owner IDs.
    for (const [index, color] of entries) {
      if (eligible[index] && !pixels.has(index)) pixels.set(index, previewColor(color));
    }
    return drawingReply({ pixels: [...pixels].sort(([a], [b]) => a - b) });
  } catch (error) {
    return drawingFailure(error);
  }
}
