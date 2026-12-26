import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { MAX_DRAWING_PIXELS, parseDrawingPixels } from "@/lib/drawing";
import { DrawingError, isDrawingError } from "@/lib/drawing-errors";

const COOKIE = "pixel_globe_rush_owner";
const MOCK_COOKIE = "pixel_globe_rush_mock_owner";
const MAX_DRAWING_BODY_LENGTH = 400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "Cache-Control": "no-store" };

export function isJsonRequest(request: NextRequest) {
  return request.headers.get("content-type")?.split(";")[0]?.trim() === "application/json";
}

export function validDraftRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2147483647;
}

export function validDrawingId(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}

export function guestCookie(request: NextRequest, mock = false) {
  const saved = request.cookies.get(mock ? MOCK_COOKIE : COOKIE)?.value;
  return validDrawingId(saved) ? saved : undefined;
}

export function draftOwner(request: NextRequest, mock = false) {
  return guestCookie(request, mock) ?? randomUUID();
}

export function drawingReply(data: unknown, owner?: string | null, status = 200, mock = false) {
  const response = NextResponse.json(data, { status, headers: NO_STORE });
  if (owner === null) response.cookies.delete(mock ? MOCK_COOKIE : COOKIE);
  if (owner) response.cookies.set(mock ? MOCK_COOKIE : COOKIE, owner, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 180,
    path: "/"
  });
  return response;
}

export async function drawingBody(request: NextRequest) {
  const length = Number(request.headers.get("content-length"));
  if (length > MAX_DRAWING_BODY_LENGTH) throw new DrawingError(413, "request_too_large", "Drawing request is too large.");
  try {
    const text = await request.text();
    if (text.length > MAX_DRAWING_BODY_LENGTH) throw new DrawingError(413, "request_too_large", "Drawing request is too large.");
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid drawing payload");
    return data as Record<string, unknown>;
  } catch (error) {
    if (isDrawingError(error)) throw error;
    throw new DrawingError(400, "invalid_json", "Expected a JSON drawing request.");
  }
}

export async function draftInput(request: NextRequest) {
  const { pixels: input, revision } = await drawingBody(request);
  const pixels = parseDrawingPixels(input);
  if (!pixels || !validDraftRevision(revision)) {
    throw new DrawingError(400, "invalid_draft", `Send a valid draft revision and up to ${MAX_DRAWING_PIXELS} unique pixels with hex colors.`);
  }
  return { pixels, revision };
}

export function drawingFailure(error: unknown) {
  if (isDrawingError(error)) {
    return drawingReply({ error: error.message, code: error.code, conflicts: error.conflicts }, undefined, error.status);
  }
  // Database errors can include connection details. Log only the error class and code.
  console.error("Pixel Globe Rush drawing request failed", error instanceof Error ? error.name : "UnknownError",
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined);
  return drawingReply({ error: "The drawing database is temporarily unavailable.", code: "database_unavailable" }, undefined, 503);
}

export function databaseDisabled() {
  return drawingReply({ error: "The drawing database has not been configured.", code: "database_disabled" }, undefined, 503);
}
