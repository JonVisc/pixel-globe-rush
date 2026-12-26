import type { Pool, PoolClient } from "pg";
import { DrawingError } from "@/lib/drawing-errors";
import { authorizeWrite, lockDraft, writeDraft } from "@/lib/drawing-store";
import type { PixelEntry } from "@/lib/drawing";
import { PaymentOutcomeUnknown } from "@/lib/payment-provider";
import type { PaymentOrder, PaymentProvider, ProviderPayment } from "@/lib/payment-provider";
import { PIXEL_PRICE_CENTS } from "@/lib/pixel-paint";
import { transaction } from "@/lib/postgres";
import { loadServerPaintEligibility } from "@/lib/server-paint-eligibility";

export type CheckoutOwner = { owner: string; subject?: string };
type PaymentStatus = "pending" | "capture_pending" | "succeeded" | "cancelled" | "declined";
type Failure = "unavailable_pixels" | "stale_draft" | "payment_declined" | "cancelled";
type Checkout = PaymentOrder & {
  drawingId: string;
  revision: number;
  pixels: PixelEntry[];
  status: PaymentStatus;
  failure: Failure | null;
};

const columns = `attempt.id, attempt.drawing_id AS "drawingId", attempt.status, attempt.failure_code AS failure,
  drawing.checkout_revision AS revision, drawing.pixels, drawing.amount_cents AS "amountCents", drawing.currency`;

async function findCheckout(client: PoolClient, buyer: CheckoutOwner, id: string, provider: PaymentProvider): Promise<Checkout> {
  const { rows: [checkout] } = await client.query<Checkout>(
    `SELECT ${columns} FROM payment_attempts attempt JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
     WHERE drawing.owner_id = $1 AND attempt.id = $2 AND attempt.provider = $3`, [buyer.owner, id, provider.name]);
  if (!checkout) throw new DrawingError(404, "checkout_not_found", "This checkout was not found.");
  return checkout;
}

function withBuyer<T>(pool: Pool, buyer: CheckoutOwner, work: (client: PoolClient) => Promise<T>) {
  return transaction(pool, async (client) => {
    await authorizeWrite(client, buyer.owner, buyer.subject);
    return work(client);
  });
}

export async function startCheckout(pool: Pool, provider: PaymentProvider, buyer: CheckoutOwner, id: string, revision: number) {
  const eligible = await loadServerPaintEligibility();
  return withBuyer(pool, buyer, async (client) => {
    const previous = await client.query<Checkout>(
      `SELECT ${columns} FROM payment_attempts attempt JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
       WHERE drawing.owner_id = $1 AND attempt.provider = $2 AND (attempt.id = $3 OR drawing.state IN ('checkout', 'securing'))
       ORDER BY (attempt.id = $3) DESC LIMIT 1`, [buyer.owner, provider.name, id]);
    if (previous.rows[0]) return previous.rows[0];
    const draft = await lockDraft(client, buyer.owner);
    if (revision !== draft.revision) throw new DrawingError(409, "stale_draft", "This draft changed. Open the latest version before checking out.");
    if (!draft.pixels.length) throw new DrawingError(400, "empty_drawing", "Paint at least one pixel before checking out.");
    const ineligible = draft.pixels.filter(([index]) => !eligible[index]).map(([index]) => index);
    if (ineligible.length) throw new DrawingError(409, "ineligible_pixels", "Remove open-water pixels from your draft before continuing.", ineligible);
    const legacy = await client.query(
      "SELECT 1 FROM pixel_drawings WHERE owner_id = $1 AND state = 'held' AND expires_at > clock_timestamp()", [buyer.owner]);
    if (legacy.rowCount) throw new DrawingError(409, "active_hold", "Release your previous reservation before checking out.");

    // The buyer's request ID identifies the payment attempt. A separate drawing records the selection.
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO pixel_drawings (id, owner_id, pixels, state, amount_cents, checkout_revision)
       VALUES (gen_random_uuid(), $1, $2, 'checkout', $3, $4) RETURNING id`,
      [buyer.owner, JSON.stringify(draft.pixels), draft.pixels.length * PIXEL_PRICE_CENTS, revision]);
    const attempt = await client.query(
      `INSERT INTO payment_attempts (id, drawing_id, provider) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [id, inserted.rows[0].id, provider.name]);
    if (!attempt.rowCount) throw new DrawingError(409, "checkout_id_unavailable", "Start checkout again to get a new request ID.");
    return findCheckout(client, buyer, id, provider);
  });
}

export async function checkoutAttemptId(pool: Pool, provider: PaymentProvider, buyer: CheckoutOwner, drawingId: string) {
  const { rows: [attempt] } = await pool.query<{ id: string }>(
    `SELECT attempt.id FROM payment_attempts attempt JOIN pixel_drawings drawing ON drawing.id = attempt.drawing_id
     WHERE drawing.id = $1 AND drawing.owner_id = $2 AND attempt.provider = $3`, [drawingId, buyer.owner, provider.name]);
  if (!attempt) throw new DrawingError(404, "checkout_not_found", "This checkout was not found.");
  return attempt.id;
}

function verify(order: PaymentOrder, payment: ProviderPayment) {
  if (payment.id !== order.id || payment.amountCents !== order.amountCents || payment.currency !== order.currency || !payment.reference) {
    throw new DrawingError(409, "payment_mismatch", "The payment details could not be verified. The checkout needs review.");
  }
  return payment;
}

async function release(client: PoolClient, checkout: Checkout, failure: Failure) {
  if (checkout.status === "capture_pending") {
    await client.query("DELETE FROM pixel_claims WHERE drawing_id = $1 AND expires_at = 'infinity'", [checkout.drawingId]);
  }
  const status = failure === "payment_declined" ? "declined" : "cancelled";
  await client.query("UPDATE pixel_drawings SET state = 'released' WHERE id = $1", [checkout.drawingId]);
  await client.query(
    "UPDATE payment_attempts SET status = $2, failure_code = $3, updated_at = clock_timestamp() WHERE id = $1", [checkout.id, status, failure]);
  return { ...checkout, status, failure } satisfies Checkout;
}

function secureCheckout(pool: Pool, provider: PaymentProvider, buyer: CheckoutOwner, id: string) {
  return withBuyer(pool, buyer, async (client) => {
    const checkout = await findCheckout(client, buyer, id, provider);
    if (checkout.status !== "pending") return checkout;
    const draft = await lockDraft(client, buyer.owner);
    if (draft.revision !== checkout.revision) return release(client, checkout, "stale_draft");

    await client.query("SAVEPOINT acquire_selection");
    const claims = await client.query(
      `INSERT INTO pixel_claims (pixel_index, color, drawing_id, expires_at)
       SELECT selection.pixel_index, selection.color, $3, 'infinity'::timestamptz
       FROM unnest($1::integer[], $2::text[]) AS selection(pixel_index, color)
       ORDER BY selection.pixel_index
       ON CONFLICT (pixel_index) DO UPDATE SET drawing_id = EXCLUDED.drawing_id, color = EXCLUDED.color,
         expires_at = EXCLUDED.expires_at, content_id = NULL
       WHERE pixel_claims.expires_at <= clock_timestamp()`,
      [checkout.pixels.map(([index]) => index), checkout.pixels.map(([, color]) => color), checkout.drawingId]);
    if (claims.rowCount !== checkout.pixels.length) {
      await client.query("ROLLBACK TO SAVEPOINT acquire_selection");
      return release(client, checkout, "unavailable_pixels");
    }
    await client.query("UPDATE pixel_drawings SET state = 'securing' WHERE id = $1", [checkout.drawingId]);
    await client.query("UPDATE payment_attempts SET status = 'capture_pending', updated_at = clock_timestamp() WHERE id = $1", [checkout.id]);
    return { ...checkout, status: "capture_pending" } satisfies Checkout;
  });
}

function applyPayment(pool: Pool, provider: PaymentProvider, buyer: CheckoutOwner, payment: ProviderPayment) {
  return withBuyer(pool, buyer, async (client) => {
    const checkout = await findCheckout(client, buyer, payment.id, provider);
    verify(checkout, payment);
    if (checkout.status === "succeeded" || checkout.status === "cancelled" || checkout.status === "declined") return checkout;
    if (payment.state === "declined" || payment.state === "cancelled") {
      return release(client, checkout, payment.state === "declined" ? "payment_declined" : "cancelled");
    }
    if (payment.state !== "captured" || checkout.status !== "capture_pending") {
      throw new PaymentOutcomeUnknown("The provider has not confirmed capture.");
    }

    const published = await client.query(
      "UPDATE pixel_claims SET expires_at = NULL WHERE drawing_id = $1 AND expires_at = 'infinity'", [checkout.drawingId]);
    if (published.rowCount !== checkout.pixels.length) throw new PaymentOutcomeUnknown("The captured checkout needs its claims reviewed.");
    await client.query(
      `UPDATE pixel_drawings SET state = 'confirmed', confirmed_at = clock_timestamp(), payment_reference = $2 WHERE id = $1`,
      [checkout.drawingId, payment.reference]);
    await client.query("UPDATE payment_attempts SET status = 'succeeded', updated_at = clock_timestamp() WHERE id = $1", [checkout.id]);
    await writeDraft(client, buyer.owner, []);
    return { ...checkout, status: "succeeded" } satisfies Checkout;
  });
}

export async function completeCheckout(pool: Pool, provider: PaymentProvider, buyer: CheckoutOwner, id: string) {
  let checkout = await withBuyer(pool, buyer, (client) => findCheckout(client, buyer, id, provider));
  if (checkout.status === "pending") {
    const observed = await provider.authorize(checkout);
    if (!observed) return checkout;
    const payment = verify(checkout, observed);
    if (payment.state !== "authorized") return applyPayment(pool, provider, buyer, payment);
    checkout = await secureCheckout(pool, provider, buyer, id);
  }
  if (checkout.status === "cancelled") await provider.cancel(checkout);
  if (checkout.status !== "capture_pending") return checkout;

  try {
    const payment = await provider.read(checkout);
    if (!payment) throw new PaymentOutcomeUnknown("The provider has not reported a payment.");
    verify(checkout, payment);
    const settled = payment.state === "authorized" ? await provider.capture(checkout) : payment;
    return await applyPayment(pool, provider, buyer, verify(checkout, settled));
  } catch (error) {
    if (!(error instanceof PaymentOutcomeUnknown)) throw error;
    // Retry the same attempt. Its claims have no timer and remain private until capture is verified.
    return checkout;
  }
}

export async function cancelCheckout(pool: Pool, provider: PaymentProvider, buyer: CheckoutOwner, id: string) {
  const checkout = await withBuyer(pool, buyer, async (client) => {
    const current = await findCheckout(client, buyer, id, provider);
    if (current.status === "pending") return release(client, current, "cancelled");
    if (current.status === "capture_pending" || current.status === "succeeded") {
      throw new DrawingError(409, "checkout_securing", "This checkout has entered payment processing. Check its payment status.");
    }
    return current;
  });
  if (checkout.status === "cancelled") await provider.cancel(checkout);
  return checkout;
}

export function recordPaymentReview(pool: Pool, provider: PaymentProvider, id: string, eventId: string, kind: "refund_review" | "dispute_review") {
  return transaction(pool, async (client) => {
    const recorded = await client.query(
      `INSERT INTO payment_events (provider, event_id, attempt_id, kind)
       SELECT provider, $3, id, $4 FROM payment_attempts WHERE id = $1 AND provider = $2 AND status = 'succeeded'
       ON CONFLICT (provider, event_id) DO NOTHING`, [id, provider.name, eventId, kind]);
    if (recorded.rowCount) {
      await client.query("UPDATE payment_attempts SET review_state = $2, updated_at = clock_timestamp() WHERE id = $1", [id, kind]);
    }
    return recorded.rowCount === 1;
  });
}
