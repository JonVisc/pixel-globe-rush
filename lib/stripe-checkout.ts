import Stripe from "stripe";
import type { Pool } from "pg";
import { completeCheckout } from "@/lib/checkout-store";
import type { CheckoutOwner } from "@/lib/checkout-store";
import { DrawingError } from "@/lib/drawing-errors";
import { validDrawingId } from "@/lib/drawing-http";
import { PaymentOutcomeUnknown } from "@/lib/payment-provider";
import type { PaymentOrder, PaymentProvider, ProviderPayment } from "@/lib/payment-provider";
import { invalidatePurchasedPixels } from "@/lib/pixel-feed-cache";
import { PIXEL_PRICE_CENTS } from "@/lib/pixel-paint";

const metadataKey = "pixel_globe_rush_attempt";
const termsKey = "pixel_globe_rush_terms";
const termsVersion = "1";

export type StripeConnection = { stripe: Stripe; livemode: boolean };

export function stripeProvider(livemode: boolean) {
  return livemode ? "stripe_live" : "stripe_sandbox";
}

function stripeKey(livemode: boolean) {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  const mode = livemode ? "live" : "test";
  return key?.startsWith(`sk_${mode}_`) || key?.startsWith(`rk_${mode}_`) ? key : undefined;
}

export function stripeClient(livemode: boolean) {
  const key = stripeKey(livemode);
  return key ? new Stripe(key, { timeout: 5000, maxNetworkRetries: 1 }) : null;
}

export function stripeErrorDetails(error: unknown) {
  if (!(error instanceof Stripe.errors.StripeError)) return undefined;
  return { type: error.type, status: error.statusCode, code: error.code, param: error.param, requestId: error.requestId };
}

function stripeConfiguration() {
  const livemode = process.env.VERCEL_ENV === "production";
  const key = stripeKey(livemode);
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!key || !secret?.startsWith("whsec_")) return null;
  return { key, secret, livemode };
}

export function stripeCheckoutMode(): "live" | "sandbox" | "paused" | undefined {
  const config = stripeConfiguration();
  if (!config || process.env.PIXEL_DRAWING_MOCK === "1" || process.env.PIXEL_SIMULATED_CHECKOUT === "1") return undefined;
  if (config.livemode) return process.env.STRIPE_LIVE_CHECKOUT === "1" ? "live" : "paused";
  return process.env.STRIPE_SANDBOX_CHECKOUT === "1" ? "sandbox" : undefined;
}

// Recovery and financial review continue even when new checkouts are paused.
export function stripeConnection() {
  const config = stripeConfiguration();
  if (!config) return null;
  return {
    stripe: new Stripe(config.key, { timeout: 5000, maxNetworkRetries: 1 }),
    livemode: config.livemode,
    secret: config.secret
  };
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

export async function stripeCheckoutOrder(pool: Pool, attempt: string, livemode: boolean): Promise<LinkedCheckout | undefined> {
  const { rows: [order] } = await pool.query<LinkedCheckout>(
    `SELECT attempt.id, attempt.status, drawing.amount_cents AS "amountCents", drawing.currency,
       drawing.created_at AS "createdAt", drawing.owner_id AS owner, owners.auth_subject AS subject,
       stripe.session_id AS "sessionId"
     FROM payment_attempts attempt JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
     JOIN owners ON owners.id = drawing.owner_id
     LEFT JOIN stripe_checkouts stripe ON stripe.payment_attempt_id = attempt.id AND stripe.livemode = $3
     WHERE attempt.id = $1 AND attempt.provider = $2`, [attempt, stripeProvider(livemode), livemode]);
  return order && { ...order, subject: order.subject ?? undefined };
}

export async function bindStripeSession(pool: Pool, order: PaymentOrder, session: Stripe.Checkout.Session, livemode: boolean) {
  if (session.livemode !== livemode || !session.id.startsWith(livemode ? "cs_live_" : "cs_test_") || session.mode !== "payment" ||
      session.metadata?.[metadataKey] !== order.id || session.amount_total !== order.amountCents ||
      session.currency?.toUpperCase() !== order.currency) throw unknownPayment();
  const intent = stripeObjectId(session.payment_intent);
  const bound = await pool.query(
    `INSERT INTO stripe_checkouts (payment_attempt_id, livemode, session_id, payment_intent_id)
     VALUES ($1, $4, $2, $3)
     ON CONFLICT (payment_attempt_id) DO UPDATE SET
       session_id = EXCLUDED.session_id, payment_intent_id = COALESCE(stripe_checkouts.payment_intent_id, EXCLUDED.payment_intent_id)
     WHERE stripe_checkouts.livemode = EXCLUDED.livemode
       AND (stripe_checkouts.session_id IS NULL OR stripe_checkouts.session_id = EXCLUDED.session_id)
       AND (stripe_checkouts.payment_intent_id IS NULL OR EXCLUDED.payment_intent_id IS NULL
         OR stripe_checkouts.payment_intent_id = EXCLUDED.payment_intent_id)`, [order.id, session.id, intent ?? null, livemode]);
  if (!bound.rowCount) throw unknownPayment();
}

export async function readStripeSession(pool: Pool, { stripe, livemode }: StripeConnection, order: PaymentOrder) {
  const linked = await stripeCheckoutOrder(pool, order.id, livemode);
  if (!linked?.sessionId) return null;
  const session = await stripe.checkout.sessions.retrieve(linked.sessionId, { expand: ["payment_intent"] });
  await bindStripeSession(pool, order, session, livemode);
  return session;
}

async function createStripeSession(stripe: Stripe, params: Stripe.Checkout.SessionCreateParams, idempotencyKey: string) {
  const directPayments = { ...params, managed_payments: { enabled: false } };
  try {
    return await stripe.checkout.sessions.create(directPayments, { idempotencyKey });
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeError) || error.rawType !== "idempotency_error") throw error;
  }

  // Replay the original parameters to recover a session that Stripe may have created before this change.
  try {
    return await stripe.checkout.sessions.create(params, { idempotencyKey });
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeInvalidRequestError) ||
        !/^(?:\[req_\w+\] )?allowed_payment_method_types cannot be used with Managed Payments\b/.test(error.message)) throw error;
  }

  // Stripe confirmed the original request was rejected, so it is safe to use a separate, stable key.
  return stripe.checkout.sessions.create(directPayments, { idempotencyKey: `${idempotencyKey}:direct-payments` });
}

export async function openStripeSession(pool: Pool, { stripe, livemode }: StripeConnection, order: PaymentOrder, origin: string) {
  const linked = await stripeCheckoutOrder(pool, order.id, livemode);
  if (!linked || linked.status !== "pending") return null;
  const existing = await readStripeSession(pool, { stripe, livemode }, order);
  if (existing) return existing.status === "open" ? existing.url : null;

  // Keep creation inside Stripe's idempotency window, even if its first response was lost.
  const expiresAt = Math.floor(linked.createdAt.getTime() / 1000) + 23 * 3600;
  if (expiresAt - Date.now() / 1000 < 1805) throw unknownPayment();
  const session = await createStripeSession(stripe, {
    mode: "payment",
    allowed_payment_method_types: ["card"],
    adaptive_pricing: { enabled: false },
    line_items: [{ quantity: order.amountCents / PIXEL_PRICE_CENTS,
      price_data: { currency: "usd", unit_amount: PIXEL_PRICE_CENTS, product_data: { name: "Pixel Globe Rush pixel" } } }],
    expires_at: expiresAt,
    metadata: { [metadataKey]: order.id, ...(livemode && { [termsKey]: termsVersion }) },
    ...(livemode && { consent_collection: { terms_of_service: "required" } }),
    payment_intent_data: { capture_method: "manual", metadata: { [metadataKey]: order.id } },
    success_url: new URL("/?resume=stripe", origin).href,
    cancel_url: new URL("/?resume=stripe_cancel", origin).href
  }, `pgr:session:${order.id}`);
  await bindStripeSession(pool, order, session, livemode);
  // A cancellation can finish while Stripe is creating the session. Never redirect to that session.
  const current = await stripeCheckoutOrder(pool, order.id, livemode);
  return current?.status === "pending" && session.status === "open" ? session.url : null;
}

function verifyIntent(order: PaymentOrder, intent: Stripe.PaymentIntent, livemode: boolean) {
  if (intent.livemode !== livemode || intent.metadata[metadataKey] !== order.id ||
      intent.amount !== order.amountCents || intent.currency.toUpperCase() !== order.currency ||
      intent.capture_method !== "manual") throw unknownPayment();
}

export function stripePayments(pool: Pool, { stripe, livemode }: StripeConnection): PaymentProvider {
  async function observe(order: PaymentOrder, session: Stripe.Checkout.Session): Promise<ProviderPayment | null> {
    const intent = session.payment_intent;
    if (typeof intent === "string") throw unknownPayment();
    if (!intent) return session.status === "expired" ? { ...order, state: "cancelled", reference: session.id } : null;
    verifyIntent(order, intent, livemode);
    if (intent.status === "canceled") return { ...order, state: "cancelled", reference: intent.id };
    if (livemode && session.status === "complete" &&
        (intent.status === "requires_capture" || intent.status === "succeeded") &&
        (session.consent?.terms_of_service !== "accepted" || !session.metadata?.[termsKey])) throw unknownPayment();
    if (session.status === "complete" && intent.status === "requires_capture" && intent.amount_capturable === order.amountCents) {
      return { ...order, state: "authorized", reference: intent.id };
    }
    if (session.status === "complete" && intent.status === "succeeded") {
      const charge = stripeObjectId(intent.latest_charge);
      if (intent.amount_received !== order.amountCents || !charge) throw unknownPayment();
      const saved = await pool.query(
        `UPDATE stripe_checkouts SET charge_id = $2 WHERE livemode = $4 AND payment_attempt_id = $1
         AND payment_intent_id = $3 AND (charge_id IS NULL OR charge_id = $2)`, [order.id, charge, intent.id, livemode]);
      if (!saved.rowCount) throw unknownPayment();
      return { ...order, state: "captured", reference: intent.id };
    }
    if (session.status === "expired" && intent.status === "requires_payment_method" && intent.amount_received === 0) {
      return { ...order, state: "cancelled", reference: intent.id };
    }
    return null;
  }

  async function read(order: PaymentOrder) {
    const session = await readStripeSession(pool, { stripe, livemode }, order);
    return session ? observe(order, session) : null;
  }

  return {
    name: stripeProvider(livemode),
    authorize: read,
    read,
    async cancel(order) {
      const session = await readStripeSession(pool, { stripe, livemode }, order);
      // A checkout requires a linked session before the buyer sees its URL or we can authorize capture.
      if (!session) return { ...order, state: "cancelled", reference: order.id };
      if (session.status === "open") {
        await stripe.checkout.sessions.expire(session.id, {}, { idempotencyKey: `pgr:expire:${order.id}` });
      } else if (typeof session.payment_intent === "object" && session.payment_intent?.status === "requires_capture") {
        verifyIntent(order, session.payment_intent, livemode);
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

export async function reconcileStripeCheckout(pool: Pool, connection: StripeConnection, attempt: string) {
  const order = await stripeCheckoutOrder(pool, attempt, connection.livemode);
  if (!order) throw new DrawingError(404, "checkout_not_found", "This checkout was not found.");
  const result = await completeCheckout(pool, stripePayments(pool, connection), order, attempt);
  if (result.status === "succeeded") invalidatePurchasedPixels();
  return result;
}

export function stripeAttempt(metadata: Stripe.Metadata | null) {
  const id = metadata?.[metadataKey];
  return validDrawingId(id) ? id : undefined;
}
