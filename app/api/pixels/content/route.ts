import type { NextRequest } from "next/server";
import { mockDrawingBackend } from "@/lib/drawing-backend";
import { databaseDisabled, drawingBody, drawingFailure, drawingReply, guestCookie } from "@/lib/drawing-http";
import { signedInSubject } from "@/lib/drawing-session";
import { isPixelIndex, parseContentEdit } from "@/lib/pixel-content";
import { editOwnedPixelContent, getOwnedPixelSelection } from "@/lib/pixel-content-store";
import { databasePool } from "@/lib/postgres";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("index");
  const index = raw && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!isPixelIndex(index)) return drawingReply({ error: "Invalid pixel index." }, undefined, 400);
  try {
    const mock = mockDrawingBackend();
    if (mock) return drawingReply({ selection: mock.getOwnedPixelSelection(index, guestCookie(request, true)) });
    const pool = databasePool();
    const selection = pool ? await getOwnedPixelSelection(pool, index, await signedInSubject(false)) : null;
    return drawingReply({ selection });
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function PUT(request: NextRequest) {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return drawingReply({ error: "Expected a JSON pixel content request." }, undefined, 415);
  }
  try {
    const mock = mockDrawingBackend();
    const pool = mock ? null : databasePool();
    if (!mock && !pool) return databaseDisabled();
    const viewer = mock ? guestCookie(request, true) : await signedInSubject(false);
    if (!viewer) return drawingReply({ error: "Sign in to edit your purchased pixels." }, undefined, 401);
    const edit = parseContentEdit(await drawingBody(request));
    if (!edit) return drawingReply({ error: "Enter a valid short statement or an HTTP or HTTPS website, and select pixels to edit." }, undefined, 400);
    if (mock) mock.editOwnedPixelContent(viewer, edit.indices, edit.content);
    else await editOwnedPixelContent(pool!, viewer, edit.indices, edit.content);
    return drawingReply({ saved: true });
  } catch (error) {
    return drawingFailure(error);
  }
}
