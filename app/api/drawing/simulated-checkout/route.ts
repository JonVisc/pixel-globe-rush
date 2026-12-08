import type { NextRequest } from "next/server";
import { cancelCheckout, checkoutAttemptId, completeCheckout, startCheckout } from "@/lib/checkout-store";
import { databaseDisabled, drawingBody, drawingFailure, drawingReply, validDrawingId } from "@/lib/drawing-http";
import { drawingSession, signedInSubject } from "@/lib/drawing-session";
import { getDraft } from "@/lib/drawing-store";
import { buyerAuthEnabled } from "@/lib/buyer-auth";
import { databasePool } from "@/lib/postgres";
import { simulatedCheckoutEnabled, simulatedPayments } from "@/lib/simulated-payments";
import type { Simulation } from "@/lib/simulated-payments";
import { invalidatePurchasedPixels } from "@/lib/pixel-feed-cache";

export const runtime = "nodejs";

async function checkout(request: NextRequest, action: "start" | "complete" | "cancel") {
  if (!simulatedCheckoutEnabled()) return drawingReply({ error: "Simulated checkout is unavailable." }, undefined, 404);
  const pool = databasePool();
  if (!pool) return databaseDisabled();
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return drawingReply({ error: "Expected a JSON checkout request." }, undefined, 415);
  }
  try {
    const subject = await signedInSubject(false);
    if (buyerAuthEnabled() && !subject) return drawingReply({ error: "Sign in to check out." }, undefined, 401);
    const session = await drawingSession(request, false, subject);
    const buyer = { owner: session.owner, subject };
    const { id, revision, scenario } = await drawingBody(request);
    if (!validDrawingId(id)) return drawingReply({ error: "Invalid checkout ID." }, undefined, 400);
    const options: Simulation[] = ["success", "declined", "interrupted_before_capture", "interrupted_after_capture"];
    if (scenario !== undefined && !options.includes(scenario as Simulation)) {
      return drawingReply({ error: "Invalid simulated payment outcome." }, undefined, 400);
    }
    const provider = simulatedPayments(pool, scenario as Simulation | undefined);
    if (action === "start") {
      if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision > 2147483647) {
        return drawingReply({ error: "Invalid draft revision." }, undefined, 400);
      }
      await startCheckout(pool, provider, buyer, id, revision);
      return drawingReply({ draft: await getDraft(pool, session.owner, subject) }, session.cookie);
    }
    const attemptId = await checkoutAttemptId(pool, provider, buyer, id);
    const result = action === "complete" ? await completeCheckout(pool, provider, buyer, attemptId) :
      await cancelCheckout(pool, provider, buyer, attemptId);
    if (result.status === "succeeded") invalidatePurchasedPixels();
    return drawingReply({ draft: await getDraft(pool, session.owner, subject), failure: result.failure }, session.cookie);
  } catch (error) {
    return drawingFailure(error);
  }
}

export function POST(request: NextRequest) {
  return checkout(request, "start");
}

export function PATCH(request: NextRequest) {
  return checkout(request, "complete");
}

export function DELETE(request: NextRequest) {
  return checkout(request, "cancel");
}
