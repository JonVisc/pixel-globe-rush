import type { NextRequest } from "next/server";
import { checkoutAttemptId, startCheckout } from "@/lib/checkout-store";
import { databaseDisabled, drawingBody, drawingFailure, drawingReply, validDrawingId } from "@/lib/drawing-http";
import { drawingSession, signedInSubject } from "@/lib/drawing-session";
import { getDraft } from "@/lib/drawing-store";
import { buyerAuthEnabled } from "@/lib/buyer-auth";
import { PaymentOutcomeUnknown } from "@/lib/payment-provider";
import { databasePool } from "@/lib/postgres";
import { openStripeSession, readStripeSession, reconcileStripeCheckout, stripeCheckoutEnabled, stripeCheckoutOrder, stripePayments, stripeSandboxClient } from "@/lib/stripe-checkout";

export const runtime = "nodejs";

async function checkout(request: NextRequest, method: "POST" | "PATCH" | "DELETE") {
  const stripe = stripeCheckoutEnabled() ? stripeSandboxClient() : null;
  if (!stripe) return drawingReply({ error: "Stripe sandbox checkout is unavailable." }, undefined, 404);
  const pool = databasePool();
  if (!pool) return databaseDisabled();
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return drawingReply({ error: "Expected a JSON checkout request." }, undefined, 415);
  }
  const protocol = process.env.VERCEL === "1" ? "https:" : request.nextUrl.protocol;
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!host || !origin || origin !== `${protocol}//${host}`) {
    return drawingReply({ error: "Invalid checkout origin." }, undefined, 403);
  }

  try {
    const subject = await signedInSubject(false);
    if (buyerAuthEnabled() && !subject) return drawingReply({ error: "Sign in to check out." }, undefined, 401);
    const session = await drawingSession(request, false, subject);
    const buyer = { owner: session.owner, subject };
    const { id, revision } = await drawingBody(request);
    if (!validDrawingId(id)) return drawingReply({ error: "Invalid checkout ID." }, undefined, 400);
    const provider = stripePayments(pool, stripe);
    let attempt: string;
    let url: string | null = null;
    if (method === "POST") {
      if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision > 2147483647) {
        return drawingReply({ error: "Invalid draft revision." }, undefined, 400);
      }
      const order = await startCheckout(pool, provider, buyer, id, revision);
      attempt = order.id;
      url = await openStripeSession(pool, stripe, order, origin);
    } else {
      attempt = await checkoutAttemptId(pool, provider, buyer, id);
      if (method === "DELETE") {
        const order = await stripeCheckoutOrder(pool, attempt);
        if (order?.status === "pending") {
          const checkout = await readStripeSession(pool, stripe, order);
          if (checkout?.status === "open") {
            try {
              await stripe.checkout.sessions.expire(checkout.id, {}, { idempotencyKey: `pgr:expire:${attempt}` });
            } catch (error) {
              // The buyer may have authorized the payment while the cancellation was in flight.
              if ((await readStripeSession(pool, stripe, order))?.status === "open") throw error;
            }
          }
        }
      }
    }
    const result = url ? null : await reconcileStripeCheckout(pool, stripe, attempt);
    return drawingReply({ draft: await getDraft(pool, session.owner, subject), url, failure: result?.failure }, session.cookie);
  } catch (error) {
    if (error instanceof PaymentOutcomeUnknown || (error instanceof Error && error.name.startsWith("Stripe"))) {
      console.error("Stripe sandbox checkout request failed", error.name);
      return drawingReply({ error: "Stripe could not confirm the checkout state. Reopen the same checkout to try again." }, undefined, 503);
    }
    return drawingFailure(error);
  }
}

export const POST = (request: NextRequest) => checkout(request, "POST");
export const PATCH = (request: NextRequest) => checkout(request, "PATCH");
export const DELETE = (request: NextRequest) => checkout(request, "DELETE");
