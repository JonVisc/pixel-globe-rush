import { randomUUID } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import type { NextRequest } from "next/server";
import { buyerAuthEnabled } from "@/lib/buyer-auth";
import { draftOwner, guestCookie } from "@/lib/drawing-http";
import { findSignedInOwner, isLinkedOwner } from "@/lib/drawing-owner";
import { DrawingError } from "@/lib/drawing-errors";
import { databasePool } from "@/lib/postgres";

export async function signedInSubject(mock: boolean) {
  if (mock || !buyerAuthEnabled()) return undefined;
  const { userId } = await auth();
  return userId ? `clerk:${userId}` : undefined;
}

type DrawingSession = { owner: string; cookie?: string; publicId?: string };

export async function drawingSession(request: NextRequest, mock: boolean, subject?: string): Promise<DrawingSession> {
  if (mock) {
    const owner = draftOwner(request, true);
    return { owner, cookie: owner };
  }
  const pool = databasePool()!;
  if (subject) {
    const account = await findSignedInOwner(pool, subject);
    if (!account) throw new DrawingError(409, "account_link_required", "Reload the page to link your draft.");
    return { owner: account.id, publicId: account.publicId };
  }
  const guest = guestCookie(request);
  const owner = guest && !await isLinkedOwner(pool, guest) ? guest : randomUUID();
  return { owner, cookie: owner };
}
