import type { Pool } from "pg";
import { PaymentOutcomeUnknown } from "@/lib/payment-provider";
import type { PaymentOrder, PaymentProvider, PaymentState, ProviderPayment } from "@/lib/payment-provider";

export type Simulation = "success" | "declined" | "interrupted_before_capture" | "interrupted_after_capture";

export function simulatedCheckoutEnabled() {
  return process.env.NODE_ENV === "development" && process.env.PIXEL_SIMULATED_CHECKOUT === "1" &&
    process.env.PIXEL_DRAWING_MOCK !== "1";
}

export function simulatedPayments(pool: Pool, scenario: Simulation = "success"): PaymentProvider {
  async function read({ id }: PaymentOrder) {
    const { rows: [payment] } = await pool.query<Omit<ProviderPayment, "reference">>(
      `SELECT attempt_id AS id, amount_cents AS "amountCents", currency, state
       FROM simulated_payments WHERE attempt_id = $1`, [id]);
    return payment ? { ...payment, reference: `simulated:${payment.id}` } : null;
  }

  async function requirePayment(order: PaymentOrder) {
    const payment = await read(order);
    if (!payment) throw new PaymentOutcomeUnknown("The simulated payment could not be found.");
    return payment;
  }

  async function create(order: PaymentOrder, state: PaymentState) {
    await pool.query(
      `INSERT INTO simulated_payments (attempt_id, amount_cents, currency, state)
       VALUES ($1, $2, $3, $4) ON CONFLICT (attempt_id) DO NOTHING`, [order.id, order.amountCents, order.currency, state]);
  }

  return {
    name: "simulated",
    read,
    async authorize(order) {
      await create(order, "authorized");
      return requirePayment(order);
    },
    async capture(order) {
      if (scenario === "interrupted_before_capture") throw new PaymentOutcomeUnknown("The capture request was interrupted.");
      const state = scenario === "declined" ? "declined" : "captured";
      await pool.query(
        `UPDATE simulated_payments SET state = $2, captured_at = CASE WHEN $2 = 'captured' THEN clock_timestamp() END
         WHERE attempt_id = $1 AND state = 'authorized'`, [order.id, state]);
      if (scenario === "interrupted_after_capture") throw new PaymentOutcomeUnknown("The capture response was interrupted.");
      return requirePayment(order);
    },
    async cancel(order) {
      // Record a cancellation even if authorization has not arrived yet.
      await create(order, "cancelled");
      await pool.query("UPDATE simulated_payments SET state = 'cancelled' WHERE attempt_id = $1 AND state = 'authorized'", [order.id]);
      return requirePayment(order);
    }
  };
}
