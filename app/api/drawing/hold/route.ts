import type { NextRequest } from "next/server";
import { databaseDisabled, draftInput, draftOwner, drawingBody, drawingFailure, drawingReply, validDrawingId } from "@/lib/drawing-http";
import { drawingBackend, mockDrawingBackend } from "@/lib/drawing-backend";
import { DrawingError } from "@/lib/drawing-errors";
import { loadServerPaintEligibility } from "@/lib/server-paint-eligibility";
import { drawingSession, signedInSubject } from "@/lib/drawing-session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const mock = mockDrawingBackend();
  if (!mock) return drawingReply({
    error: "Online checkout is still in development.", code: "checkout_unavailable"
  }, undefined, 503);
  const owner = draftOwner(request, true);
  try {
    const { pixels, revision } = await draftInput(request);
    const eligible = await loadServerPaintEligibility();
    const ineligible = pixels.filter(([index]) => !eligible[index]).map(([index]) => index);
    if (ineligible.length) {
      throw new DrawingError(409, "ineligible_pixels", "Remove open-water pixels from your draft before continuing.", ineligible);
    }
    return drawingReply(mock.holdDrawing(owner, pixels, revision), owner, 200, true);
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function DELETE(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return databaseDisabled();
  try {
    const subject = await signedInSubject(backend.mock);
    const session = await drawingSession(request, backend.mock, subject);
    const { id } = await drawingBody(request);
    if (!validDrawingId(id)) return drawingReply({ error: "Invalid hold ID." }, undefined, 400);
    return drawingReply(await backend.releaseDrawing(session.owner, id, subject), session.cookie, 200, backend.mock);
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function PATCH(request: NextRequest) {
  const mock = mockDrawingBackend();
  if (!mock) return drawingReply({ error: "Mock confirmation is unavailable." }, undefined, 404);
  const owner = draftOwner(request, true);
  try {
    const { id } = await drawingBody(request);
    if (!validDrawingId(id)) return drawingReply({ error: "Invalid hold ID." }, undefined, 400);
    return drawingReply(mock.confirmMockDrawing(owner, id), owner, 200, true);
  } catch (error) {
    return drawingFailure(error);
  }
}
