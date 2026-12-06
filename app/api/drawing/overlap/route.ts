import type { NextRequest } from "next/server";
import { drawingBackend } from "@/lib/drawing-backend";
import { drawingFailure, drawingReply, guestCookie } from "@/lib/drawing-http";
import { drawingSession, signedInSubject } from "@/lib/drawing-session";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return drawingReply({ overlap: false });
  try {
    const subject = await signedInSubject(backend.mock);
    if (!subject && !guestCookie(request, backend.mock)) return drawingReply({ overlap: false });
    const session = await drawingSession(request, backend.mock, subject);
    return drawingReply({ overlap: await backend.hasDraftOverlap(session.owner, subject) });
  } catch (error) {
    return drawingFailure(error);
  }
}
