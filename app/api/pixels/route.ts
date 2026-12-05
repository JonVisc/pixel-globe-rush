import type { NextRequest } from "next/server";
import { drawingFailure, drawingReply } from "@/lib/drawing-http";
import { drawingBackend } from "@/lib/drawing-backend";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return drawingReply({ pixels: [], next: null });
  const after = Number(request.nextUrl.searchParams.get("after") ?? "-1");
  if (!Number.isInteger(after) || after < -1 || after >= COLUMNS * ROWS) {
    return drawingReply({ error: "Invalid page cursor." }, undefined, 400);
  }
  try {
    return drawingReply(await backend.listConfirmedPixels(after));
  } catch (error) {
    return drawingFailure(error);
  }
}
