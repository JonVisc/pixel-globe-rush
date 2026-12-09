import Stripe from "stripe";
import type { Pool } from "pg";
import { completeCheckout } from "@/lib/checkout-store";
import type { CheckoutOwner } from "@/lib/checkout-store";
import { DrawingError } from "@/lib/drawing-store";
import { validDrawingId } from "@/lib/drawing-http";
import { PaymentOutcomeUnknown } from "@/lib/payment-provider";
import type { PaymentOrder, PaymentProvider, ProviderPayment } from "@/lib/payment-provider";
import { invalidatePurchasedPixels } from "@/lib/pixel-feed-cache";
import { PIXEL_PRICE_CENTS } from "@/lib/pixel-paint";

export const STRIPE_SANDBOX_PROVIDER = "stripe_sandbox";
const metadataKey = "pixel_globe_rush_attempt";

export function stripeSandboxClient() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  return key?.startsWith("sk_test_") ? new Stripe(key, { timeout: 5000, maxNetworkRetries: 1 }) : null;
}

export function stripeCheckoutEnabled() {
  return process.env.STRIPE_SANDBOX_CHECKOUT === "1" && process.env.VERCEL_ENV !== "production" &&
    process.env.PIXEL_DRAWING_MOCK !== "1" && process.env.PIXEL_SIMULATED_CHECKOUT !== "1" &&
    Boolean(process.env.STRIPE_SECRET_KEY?.trim().startsWith("sk_test_") &&
      process.env.STRIPE_WEBHOOK_SECRET?.trim().startsWith("whsec_"));
}

function unknownPayment() {
  return new PaymentOutcomeUnknown("Stripe has not confirmed the checkout state. Check the same payment again.");
}

export function stripeObjectId(object: string | { id: string } | null | undefined) {
  return typeof object === "string" ? object : object?.id;
}

type LinkedCheckout = PaymentOrder & CheckoutOwner & {
  sessionId: string | null;
  status: string;
  createdAt: Date;
};

export async function stripeCheckoutOrder(pool: Pool, attempt: string): Promise<LinkedCheckout | undefined> {
  const { rows: [order] } = await pool.query<LinkedCheckout>(
    `SELECT attempt.id, attempt.status, drawing.amount_cents AS "amountCents", drawing.currency,
       drawing.created_at AS "createdAt", drawing.owner_id AS owner, owners.auth_subject AS subject,
       stripe.session_id AS "sessionId"
     FROM payment_attempts attempt JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
     JOIN owners ON owners.id = drawing.owner_id
     LEFT JOIN stripe_checkouts stripe ON stripe.payment_attempt_id = attempt.id AND NOT stripe.livemode
     WHERE attempt.id = $1 AND attempt.provider = $2`, [attempt, STRIPE_SANDBOX_PROVIDER]);
  return order && { ...order, subject: order.subject ?? undefined };
}

export async function bindStripeSession(pool: Pool, order: PaymentOrder, session: Stripe.Checkout.Session) {
  if (session.livemode || !session.id.startsWith("cs_test_") || session.mode !== "payment" ||
      session.metadata?.[metadataKey] !== order.id || session.amount_total !== order.amountCents ||
      session.currency?.toUpperCase() !== order.currency) throw unknownPayment();
  const intent = stripeObjectId(session.payment_intent);
  const bound = await pool.query(
    `INSERT INTO stripe_checkouts (payment_attempt_id, livemode, session_id, payment_intent_id)
     VALUES ($1, false, $2, $3)
     ON CONFLICT (payment_attempt_id) DO UPDATE SET
       session_id = EXCLUDED.session_id, payment_intent_id = COALESCE(stripe_checkouts.payment_intent_id, EXCLUDED.payment_intent_id)
     WHERE NOT stripe_checkouts.livemode
       AND (stripe_checkouts.session_id IS NULL OR stripe_checkouts.session_id = EXCLUDED.session_id)
       AND (stripe_checkouts.payment_intent_id IS NULL OR EXCLUDED.payment_intent_id IS NULL
         OR stripe_checkouts.payment_intent_id = EXCLUDED.payment_intent_id)`, [order.id, session.id, intent ?? null]);
  if (!bound.rowCount) throw unknownPayment();
}

export async function readStripeSession(pool: Pool, stripe: Stripe, order: PaymentOrder) {
  const linked = await stripeCheckoutOrder(pool, order.id);
  if (!linked?.sessionId) return null;
  const session = await stripe.checkout.sessions.retrieve(linked.sessionId, { expand: ["payment_intent"] });
  await bindStripeSession(pool, order, session);
  return session;
}

export async function openStripeSession(pool: Pool, stripe: Stripe, order: PaymentOrder, origin: string) {
  const linked = await stripeCheckoutOrder(pool, order.id);
  if (!linked || linked.status !== "pending") return null;
  const existing = await readStripeSession(pool, stripe, order);
  if (existing) return existing.status === "open" ? existing.url : null;

  // Keep creation inside Stripe's idempotency window, even if its first response was lost.
  const expiresAt = Math.floor(linked.createdAt.getTime() / 1000) + 23 * 3600;
  if (expiresAt - Date.now() / 1000 < 1805) throw unknownPayment();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    allowed_payment_method_types: ["card"],
    adaptive_pricing: { enabled: false },
    line_items: [{ quantity: order.amountCents / PIXEL_PRICE_CENTS,
      price_data: { currency: "usd", unit_amount: PIXEL_PRICE_CENTS, product_data: { name: "Pixel Globe Rush pixel" } } }],
    expires_at: expiresAt,
    metadata: { [metadataKey]: order.id },
    payment_intent_data: { capture_method: "manual", metadata: { [metadataKey]: order.id } },
    success_url: new URL("/?resume=stripe", origin).href,
    cancel_url: new URL("/?resume=stripe_cancel", origin).href
  }, { idempotencyKey: `pgr:session:${order.id}` });
  await bindStripeSession(pool, order, session);
  return session.status === "open" ? session.url : null;
}

function verifyIntent(order: PaymentOrder, intent: Stripe.PaymentIntent) {
  if (intent.livemode || intent.metadata[metadataKey] !== order.id ||
      intent.amount !== order.amountCents || intent.currency.toUpperCase() !== order.currency ||
      intent.capture_method !== "manual") throw unknownPayment();
}

export function stripePayments(pool: Pool, stripe: Stripe): PaymentProvider {
  async function observe(order: PaymentOrder, session: Stripe.Checkout.Session): Promise<ProviderPayment | null> {
    const intent = session.payment_intent;
    if (typeof intent === "string") throw unknownPayment();
    if (!intent) return session.status === "expired" ? { ...order, state: "cancelled", reference: session.id } : null;
    verifyIntent(order, intent);
    if (intent.status === "canceled") return { ...order, state: "cancelled", reference: intent.id };
    if (session.status === "complete" && intent.status === "requires_capture" && intent.amount_capturable === order.amountCents) {
      return { ...order, state: "authorized", reference: intent.id };
    }
    if (session.status === "complete" && intent.status === "succeeded") {
      const charge = stripeObjectId(intent.latest_charge);
      if (intent.amount_received !== order.amountCents || !charge) throw unknownPayment();
      const saved = await pool.query(
        `UPDATE stripe_checkouts SET charge_id = $2 WHERE NOT livemode AND payment_attempt_id = $1
         AND payment_intent_id = $3 AND (charge_id IS NULL OR charge_id = $2)`, [order.id, charge, intent.id]);
      if (!saved.rowCount) throw unknownPayment();
      return { ...order, state: "captured", reference: intent.id };
    }
    if (session.status === "expired" && intent.status === "requires_payment_method" && intent.amount_received === 0) {
      return { ...order, state: "cancelled", reference: intent.id };
    }
    return null;
  }

  async function read(order: PaymentOrder) {
    const session = await readStripeSession(pool, stripe, order);
    return session ? observe(order, session) : null;
  }

  return {
    name: STRIPE_SANDBOX_PROVIDER,
    authorize: read,
    read,
    async cancel(order) {
      const session = await readStripeSession(pool, stripe, order);
      if (!session) throw unknownPayment();
      if (session.status === "open") {
        await stripe.checkout.sessions.expire(session.id, {}, { idempotencyKey: `pgr:expire:${order.id}` });
      } else if (typeof session.payment_intent === "object" && session.payment_intent?.status === "requires_capture") {
        verifyIntent(order, session.payment_intent);
        await stripe.paymentIntents.cancel(session.payment_intent.id, {}, { idempotencyKey: `pgr:cancel:${order.id}` });
      }
      const final = await read(order);
      if (final?.state !== "cancelled") throw unknownPayment();
      return final;
    },
    async capture(order) {
      const payment = await read(order);
      if (!payment) throw unknownPayment();
      if (payment.state !== "authorized") return payment;
      try {
        await stripe.paymentIntents.capture(payment.reference, { amount_to_capture: order.amountCents },
          { idempotencyKey: `pgr:capture:${order.id}` });
      } catch {
        // Stripe may have captured before the connection closed.
        throw unknownPayment();
      }
      const captured = await read(order);
      if (!captured) throw unknownPayment();
      return captured;
    }
  };
}

export async function reconcileStripeCheckout(pool: Pool, stripe: Stripe, attempt: string) {
  const order = await stripeCheckoutOrder(pool, attempt);
  if (!order) throw new DrawingError(404, "checkout_not_found", "This checkout was not found.");
  const result = await completeCheckout(pool, stripePayments(pool, stripe), order, attempt);
  if (result.status === "succeeded") invalidatePurchasedPixels();
  return result;
}

export function stripeAttempt(metadata: Stripe.Metadata | null) {
  const id = metadata?.[metadataKey];
  return validDrawingId(id) ? id : undefined;
}
