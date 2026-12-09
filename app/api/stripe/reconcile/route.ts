import { timingSafeEqual } from "node:crypto";
import { databasePool } from "@/lib/postgres";
import { stripeConnection } from "@/lib/stripe-checkout";
import { processStripeInbox, sweepStripeCheckouts } from "@/lib/stripe-worker";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const configured = process.env.CRON_SECRET?.trim();
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${configured ?? ""}`);
  if (!configured || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return new Response(null, { status: 401 });
  }
  const connection = stripeConnection();
  const pool = databasePool();
  if (!connection || !pool) return Response.json({ error: "Stripe reconciliation is unavailable." }, { status: 503 });
  const deadline = Date.now() + 35_000;
  let processed = 0;
  while (processed < 12 && Date.now() < deadline && await processStripeInbox(pool, connection)) processed++;
  if (Date.now() < deadline) await sweepStripeCheckouts(pool, connection);
  return Response.json({ processed });
}
