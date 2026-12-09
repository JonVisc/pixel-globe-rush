import type { Pool } from "pg";
import type Stripe from "stripe";
import type { StripeConnection } from "@/lib/stripe-checkout";
import { PaymentOutcomeUnknown } from "@/lib/payment-provider";
import { transaction } from "@/lib/postgres";
import { bindStripeSession, reconcileStripeCheckout, stripeAttempt, stripeCheckoutOrder, stripeObjectId, stripeProvider } from "@/lib/stripe-checkout";

type LeasedEvent = { id: string; type: string; objectId: string; lease: string; retries: number };

async function reconcileReview(pool: Pool, { stripe, livemode }: StripeConnection, kind: "refund" | "dispute", id: string) {
  // Serialize canonical reads for the same review so a slower delivery can't overwrite a newer status.
  await transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [id]);
    const review = kind === "refund" ? await stripe.refunds.retrieve(id) : await stripe.disputes.retrieve(id);
    const intent = stripeObjectId(review.payment_intent);
    if (("livemode" in review && review.livemode !== livemode) || !review.status) return;
    const charge = stripeObjectId(review.charge);
    if (!intent && !charge) return;
    const { rows: [purchase] } = await client.query<{ id: string; status: string; currency: string }>(
      `SELECT stripe.payment_attempt_id AS id, attempt.status, drawing.currency
       FROM stripe_checkouts stripe JOIN payment_attempts attempt ON attempt.id = stripe.payment_attempt_id
       JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
       WHERE stripe.livemode = $4 AND attempt.provider = $3
         AND (stripe.payment_intent_id = $1 OR stripe.charge_id = $2)`, [intent ?? null, charge ?? null, stripeProvider(livemode), livemode]);
    if (!purchase) {
      const paymentId = intent ?? stripeObjectId((await stripe.charges.retrieve(charge!)).payment_intent);
      if (paymentId && stripeAttempt((await stripe.paymentIntents.retrieve(paymentId)).metadata)) {
        throw new PaymentOutcomeUnknown("Stripe review is waiting for the purchase to be linked.");
      }
      return;
    }
    if (purchase.status !== "succeeded" || purchase.currency !== review.currency.toUpperCase()) {
      throw new PaymentOutcomeUnknown("Stripe review is waiting for the purchase to settle.");
    }
    const due = "evidence_details" in review ? review.evidence_details.due_by : null;
    const retain = kind === "refund" ? ["failed", "canceled"].includes(review.status) : ["won", "warning_closed", "prevented"].includes(review.status);
    await client.query(
      `INSERT INTO stripe_payment_reviews (livemode, review_type, stripe_object_id, payment_attempt_id,
         amount_cents, currency, stripe_outcome, evidence_due_at, disposition, reviewed_by, reviewed_at)
       VALUES ($9, $1, $2, $3, $4, $5, $6, to_timestamp($7), $8,
         CASE WHEN $8 = 'retain' THEN 'stripe' END, CASE WHEN $8 = 'retain' THEN clock_timestamp() END)
       ON CONFLICT (livemode, review_type, stripe_object_id) DO UPDATE SET
         amount_cents = EXCLUDED.amount_cents, stripe_outcome = EXCLUDED.stripe_outcome,
         evidence_due_at = EXCLUDED.evidence_due_at,
         disposition = EXCLUDED.disposition, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at
       WHERE stripe_payment_reviews.payment_attempt_id = EXCLUDED.payment_attempt_id
         AND stripe_payment_reviews.disposition IN ('open', 'retain')
         AND (stripe_payment_reviews.reviewed_by IS NULL OR stripe_payment_reviews.reviewed_by = 'stripe')`,
      [kind, id, purchase.id, review.amount, purchase.currency, review.status, due, retain ? "retain" : "open", livemode]);
  });
}

async function reconcileEvent(pool: Pool, connection: StripeConnection, event: LeasedEvent) {
  const { stripe, livemode } = connection;
  if (event.type.startsWith("refund.")) return reconcileReview(pool, connection, "refund", event.objectId);
  if (event.type.startsWith("charge.dispute.")) return reconcileReview(pool, connection, "dispute", event.objectId);

  let session: Stripe.Checkout.Session | undefined;
  let attempt: string | undefined;
  if (event.type.startsWith("checkout.session.")) {
    session = await stripe.checkout.sessions.retrieve(event.objectId);
    if (session.livemode !== livemode) return;
    attempt = stripeAttempt(session.metadata);
  } else {
    const intent = await stripe.paymentIntents.retrieve(event.objectId);
    if (intent.livemode !== livemode) return;
    attempt = stripeAttempt(intent.metadata);
    if (!attempt) return;
    const order = await stripeCheckoutOrder(pool, attempt, livemode);
    if (!order) return;
    session = order.sessionId ? await stripe.checkout.sessions.retrieve(order.sessionId) :
      (await stripe.checkout.sessions.list({ payment_intent: intent.id, limit: 2 })).data.find(
        (candidate) => stripeAttempt(candidate.metadata) === attempt);
    if (!session || stripeObjectId(session.payment_intent) !== intent.id) {
      throw new PaymentOutcomeUnknown("Stripe Checkout has not linked this PaymentIntent.");
    }
  }
  if (!attempt) return;
  const order = await stripeCheckoutOrder(pool, attempt, livemode);
  if (!order) return;
  await bindStripeSession(pool, order, session, livemode);
  if (order.status === "succeeded") return;
  const result = await reconcileStripeCheckout(pool, connection, attempt);
  if (result.status === "capture_pending") throw new PaymentOutcomeUnknown("Stripe capture is awaiting reconciliation.");
}

export async function processStripeInbox(pool: Pool, connection: StripeConnection, eventId?: string) {
  const { livemode } = connection;
  const { rows: [event] } = await pool.query<LeasedEvent>(
    `WITH next AS (
       SELECT event_id FROM stripe_webhook_events WHERE livemode = $2 AND ($1::text IS NULL OR event_id = $1)
         AND status IN ('pending', 'processing') AND COALESCE(lease_until, available_at) <= clock_timestamp()
       ORDER BY received_at FOR UPDATE SKIP LOCKED LIMIT 1
     )
     UPDATE stripe_webhook_events inbox SET status = 'processing', lease_until = clock_timestamp() + interval '2 minutes'
     FROM next WHERE inbox.livemode = $2 AND inbox.event_id = next.event_id
     RETURNING inbox.event_id AS id, inbox.event_type AS type, inbox.object_id AS "objectId",
       inbox.lease_until::text AS lease, inbox.retry_count AS retries`, [eventId ?? null, livemode]);
  if (!event) return false;
  try {
    await reconcileEvent(pool, connection, event);
    await pool.query(`UPDATE stripe_webhook_events SET status = 'processed', lease_until = NULL
      WHERE livemode = $3 AND event_id = $1 AND lease_until = $2::timestamptz`, [event.id, event.lease, livemode]);
  } catch (error) {
    console.error("Stripe event reconciliation failed", event.id, event.type, error instanceof Error ? error.name : "UnknownError");
    await pool.query(
      `UPDATE stripe_webhook_events SET status = 'pending', lease_until = NULL, retry_count = retry_count + 1,
         available_at = clock_timestamp() + $3 * interval '1 second'
       WHERE livemode = $4 AND event_id = $1 AND lease_until = $2::timestamptz`,
      [event.id, event.lease, Math.min(3600, 15 * 2 ** Math.min(event.retries, 8)), livemode]);
  }
  return true;
}

export async function sweepStripeCheckouts(pool: Pool, connection: StripeConnection) {
  const { livemode } = connection;
  const { rows } = await pool.query<{ id: string }>(
    `SELECT attempt.id FROM payment_attempts attempt
     JOIN stripe_checkouts stripe ON stripe.payment_attempt_id = attempt.id
     WHERE stripe.livemode = $2 AND stripe.session_id IS NOT NULL AND attempt.provider = $1
       AND attempt.status IN ('capture_pending', 'pending') AND attempt.updated_at < clock_timestamp() - interval '2 minutes'
     ORDER BY (attempt.status = 'capture_pending') DESC, attempt.updated_at LIMIT 8`, [stripeProvider(livemode), livemode]);
  const deadline = Date.now() + 18_000;
  for (const { id } of rows) {
    if (Date.now() >= deadline) break;
    try {
      await reconcileStripeCheckout(pool, connection, id);
    } catch (error) {
      console.error("Stripe checkout reconciliation failed", id, error instanceof Error ? error.name : "UnknownError");
    } finally {
      await pool.query("UPDATE payment_attempts SET updated_at = clock_timestamp() WHERE id = $1", [id]);
    }
  }
}
