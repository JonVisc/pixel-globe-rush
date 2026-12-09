import { timingSafeEqual } from "node:crypto";
import { databasePool } from "@/lib/postgres";
import { stripeSandboxClient } from "@/lib/stripe-checkout";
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
  const stripe = stripeSandboxClient();
  const pool = databasePool();
  if (!stripe || !pool) return Response.json({ processed: 0 });
  const deadline = Date.now() + 35_000;
  let processed = 0;
  while (processed < 12 && Date.now() < deadline && await processStripeInbox(pool, stripe)) processed++;
  if (Date.now() < deadline) await sweepStripeCheckouts(pool, stripe);
  return Response.json({ processed });
}
