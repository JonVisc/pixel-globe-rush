import type { NextRequest } from "next/server";
import { databaseDisabled, draftInput, drawingFailure, drawingReply, guestCookie } from "@/lib/drawing-http";
import { drawingBackend } from "@/lib/drawing-backend";
import { buyerAuthEnabled } from "@/lib/buyer-auth";
import { findSignedInOwner, linkDrawingOwner } from "@/lib/drawing-owner";
import { drawingSession, signedInSubject } from "@/lib/drawing-session";
import { databasePool } from "@/lib/postgres";
import { simulatedCheckoutEnabled } from "@/lib/simulated-payments";
import { stripeCheckoutMode } from "@/lib/stripe-checkout";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return drawingReply({ enabled: false });
  try {
    const subject = await signedInSubject(backend.mock);
    if (subject && (guestCookie(request) || !await findSignedInOwner(databasePool()!, subject))) {
      return drawingReply({ enabled: true, linkRequired: true });
    }
    const session = await drawingSession(request, backend.mock, subject);
    const draft = await backend.getDraft(session.owner, subject);
    if (simulatedCheckoutEnabled()) draft.simulatedCheckout = true;
    if (!backend.mock) draft.stripeCheckout = stripeCheckoutMode();
    if (session.publicId) draft.account = { publicId: session.publicId };
    else if (!backend.mock && buyerAuthEnabled()) draft.requireSignIn = true;
    return drawingReply(draft, session.cookie, 200, backend.mock);
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function POST(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return databaseDisabled();
  // A cross-origin form must not attach browser data to an account.
  if (request.headers.get("content-type") !== "application/json") {
    return drawingReply({ error: "Expected a JSON account request." }, undefined, 415);
  }
  try {
    const subject = await signedInSubject(backend.mock);
    if (!subject) return drawingReply({ error: "Sign in to link your draft." }, undefined, 401);
    const account = await linkDrawingOwner(databasePool()!, subject, guestCookie(request));
    const draft = await backend.getDraft(account.id, subject);
    return drawingReply({
      ...draft, simulatedCheckout: simulatedCheckoutEnabled() || undefined,
      stripeCheckout: stripeCheckoutMode(), account: { publicId: account.publicId }, draftLinkPending: account.draftLinkPending
    }, account.draftLinkPending ? undefined : null);
  } catch (error) {
    return drawingFailure(error);
  }
}

export async function PUT(request: NextRequest) {
  const backend = drawingBackend();
  if (!backend) return databaseDisabled();
  try {
    const subject = await signedInSubject(backend.mock);
    const session = await drawingSession(request, backend.mock, subject);
    const { pixels, revision } = await draftInput(request);
    return drawingReply(await backend.saveDraft(session.owner, pixels, revision, subject), session.cookie, 200, backend.mock);
  } catch (error) {
    return drawingFailure(error);
  }
}
