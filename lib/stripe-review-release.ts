import type { Pool } from "pg";
import type { StripeConnection } from "@/lib/stripe-checkout";
import { transaction } from "@/lib/postgres";
import { stripeAttempt, stripeObjectId, stripeProvider } from "@/lib/stripe-checkout";

export async function releaseStripeReview(pool: Pool, { stripe, livemode }: StripeConnection, reviewId: string, operator: string) {
  const kind = reviewId.startsWith("re_") ? "refund" : reviewId.startsWith("dp_") ? "dispute" : null;
  const reviewer = operator.trim();
  if (!kind || !/^\w+$/.test(reviewId) || !reviewer || reviewer.length > 120) {
    throw new Error("Supply a Stripe refund or dispute ID and an operator name.");
  }
  return transaction(pool, async (client) => {
    const { rows: [saved] } = await client.query<{
      id: string; intent: string; charge: string; drawing: string; amount: number; currency: string; count: number; disposition: string;
    }>(
      `SELECT attempt.id, stripe.payment_intent_id AS intent, stripe.charge_id AS charge,
         drawing.id AS drawing, drawing.amount_cents AS amount, drawing.currency,
         jsonb_array_length(drawing.pixels) AS count, review.disposition
       FROM stripe_payment_reviews review JOIN stripe_checkouts stripe ON stripe.payment_attempt_id = review.payment_attempt_id
       JOIN payment_attempts attempt ON attempt.id = stripe.payment_attempt_id
       JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
       WHERE review.livemode = $4 AND stripe.livemode = $4 AND review.review_type = $1 AND review.stripe_object_id = $2
         AND attempt.provider = $3 AND attempt.status = 'succeeded'
       FOR UPDATE OF attempt, review`, [kind, reviewId, stripeProvider(livemode), livemode]);
    if (!saved?.intent || !saved.charge) throw new Error("The review is not linked to a verified Stripe purchase.");
    if (saved.disposition === "released") return 0;
    if (!["open", "release_approved"].includes(saved.disposition)) throw new Error("This review does not permit release.");
    const [review, intent] = await Promise.all([
      kind === "refund" ? stripe.refunds.retrieve(reviewId) : stripe.disputes.retrieve(reviewId),
      stripe.paymentIntents.retrieve(saved.intent)
    ]);
    const outcome = kind === "refund" ? "succeeded" : "lost";
    if (("livemode" in review && review.livemode !== livemode) || intent.livemode !== livemode || intent.status !== "succeeded" ||
        stripeAttempt(intent.metadata) !== saved.id || intent.amount_received !== saved.amount ||
        intent.currency.toUpperCase() !== saved.currency || stripeObjectId(intent.latest_charge) !== saved.charge ||
        stripeObjectId(review.charge) !== saved.charge ||
        (stripeObjectId(review.payment_intent) && stripeObjectId(review.payment_intent) !== intent.id) ||
        review.status !== outcome || review.amount !== saved.amount || review.currency.toUpperCase() !== saved.currency) {
      throw new Error("Stripe has not verified a settled full reversal for this purchase.");
    }
    if (kind === "refund") {
      const disputes = await stripe.disputes.list({ charge: saved.charge, limit: 100 });
      if (disputes.has_more || disputes.data.some(({ status }) => !["won", "lost", "warning_closed", "prevented"].includes(status))) {
        throw new Error("Resolve any open disputes before releasing this purchase.");
      }
    }
    const deleted = await client.query("DELETE FROM pixel_claims WHERE drawing_id = $1 AND expires_at IS NULL", [saved.drawing]);
    if (deleted.rowCount !== saved.count) throw new Error("The confirmed claims did not match the original purchase.");
    await client.query(
      `UPDATE stripe_payment_reviews SET stripe_outcome = $3, disposition = 'released', reviewed_by = $4,
         reviewed_at = clock_timestamp(), released_at = clock_timestamp()
       WHERE livemode = $5 AND review_type = $1 AND stripe_object_id = $2`, [kind, reviewId, outcome, reviewer, livemode]);
    return deleted.rowCount;
  });
}
