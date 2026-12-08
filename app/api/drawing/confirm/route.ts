import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { databaseDisabled, drawingBody, drawingFailure, drawingReply, validDrawingId } from "@/lib/drawing-http";
import { mockDrawingEnabled } from "@/lib/drawing-backend";
import { confirmDrawing } from "@/lib/drawing-store";
import { databasePool } from "@/lib/postgres";
import { invalidatePurchasedPixels } from "@/lib/pixel-feed-cache";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (mockDrawingEnabled()) return drawingReply({ error: "Use mock confirmation in mock mode." }, undefined, 404);
  const token = process.env.PIXEL_CONFIRMATION_TOKEN?.trim();
  if (!token) return drawingReply({ error: "Payment confirmation is not configured." }, undefined, 503);
  const expected = Buffer.from(`Bearer ${token}`);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return drawingReply({ error: "Unauthorized." }, undefined, 401);
  }
  const pool = databasePool();
  if (!pool) return databaseDisabled();
  try {
    const { id, paymentReference, amountCents, currency } = await drawingBody(request);
    if (!validDrawingId(id) || typeof paymentReference !== "string" || !paymentReference.trim() ||
        paymentReference.length > 200 || typeof amountCents !== "number" || !Number.isSafeInteger(amountCents) ||
        amountCents < 1 || currency !== "USD") {
      return drawingReply({ error: "Expected a hold ID, payment reference, and USD amount in cents." }, undefined, 400);
    }
    const drawing = await confirmDrawing(pool, id, paymentReference.trim(), amountCents);
    invalidatePurchasedPixels();
    return drawingReply({ drawing });
  } catch (error) {
    return drawingFailure(error);
  }
}
