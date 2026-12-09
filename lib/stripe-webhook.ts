import Stripe from "stripe";
import type { Pool } from "pg";

const acceptedEvents = new Set<string>([
  "checkout.session.completed", "checkout.session.expired",
  "payment_intent.amount_capturable_updated", "payment_intent.succeeded", "payment_intent.canceled", "payment_intent.payment_failed",
  "refund.created", "refund.updated", "refund.failed",
  "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed"
]);

type InboxEvent = { id: string; type: string; objectId: string; livemode: boolean };
type Verification = { status: "accepted"; event: InboxEvent } | { status: "ignored" | "invalid" | "wrong_mode" };

export function verifyStripeEvent(body: Buffer, signature: string, signingSecret: string, livemode: boolean): Verification {
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(body, signature, signingSecret);
  } catch {
    return { status: "invalid" };
  }
  if (event?.object !== "event" || typeof event.id !== "string" || !event.id.startsWith("evt_") ||
      typeof event.type !== "string" || typeof event.livemode !== "boolean") return { status: "invalid" };
  if (event.livemode !== livemode) return { status: "wrong_mode" };
  if (!acceptedEvents.has(event.type)) return { status: "ignored" };
  const object = event.data?.object;
  if (!object || typeof object !== "object" || !("id" in object) || typeof object.id !== "string" || !object.id) {
    return { status: "invalid" };
  }
  return { status: "accepted", event: { id: event.id, type: event.type, objectId: object.id, livemode } };
}

export async function enqueueStripeEvent(pool: Pool, { id, type, objectId, livemode }: InboxEvent) {
  const inserted = await pool.query(
    `INSERT INTO stripe_webhook_events (livemode, event_id, event_type, object_id)
     VALUES ($1, $2, $3, $4) ON CONFLICT (livemode, event_id) DO NOTHING`, [livemode, id, type, objectId]);
  return inserted.rowCount === 1;
}
