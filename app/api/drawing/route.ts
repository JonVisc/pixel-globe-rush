import type { NextRequest } from "next/server";
import { databaseDisabled, draftInput, draftOwner, drawingFailure, drawingReply } from "@/lib/drawing-http";
import { drawingBackend } from "@/lib/drawing-backend";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return drawingReply({ enabled: false });
  const owner = draftOwner(request, backend.mock);
  try {
    return drawingReply(await backend.getDraft(owner), owner, 200, backend.mock);
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function PUT(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return databaseDisabled();
  const owner = draftOwner(request, backend.mock);
  try {
    const { pixels, revision } = await draftInput(request);
    return drawingReply(await backend.saveDraft(owner, pixels, revision), owner, 200, backend.mock);
  } catch (error) {
    return drawingFailure(error);
  }
}
