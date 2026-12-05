import type { NextRequest } from "next/server";
import { databaseDisabled, draftInput, draftOwner, drawingBody, drawingFailure, drawingReply, validDrawingId } from "@/lib/drawing-http";
import { drawingBackend, mockDrawingBackend } from "@/lib/drawing-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return databaseDisabled();
  const owner = draftOwner(request, backend.mock);
  try {
    const { pixels, revision } = await draftInput(request);
    return drawingReply(await backend.holdDrawing(owner, pixels, revision), owner, 200, backend.mock);
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function DELETE(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return databaseDisabled();
  const owner = draftOwner(request, backend.mock);
  try {
    const { id } = await drawingBody(request);
    if (!validDrawingId(id)) return drawingReply({ error: "Invalid hold ID." }, undefined, 400);
    return drawingReply(await backend.releaseDrawing(owner, id), owner, 200, backend.mock);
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
