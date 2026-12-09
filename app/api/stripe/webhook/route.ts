import { after } from "next/server";
import { databasePool } from "@/lib/postgres";
import { stripeSandboxClient } from "@/lib/stripe-checkout";
import { enqueueStripeEvent, verifySandboxStripeEvent } from "@/lib/stripe-webhook";
import { processStripeInbox } from "@/lib/stripe-worker";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret?.startsWith("whsec_") || !process.env.STRIPE_SECRET_KEY?.trim().startsWith("sk_test_")) {
    return Response.json({ error: "Sandbox Stripe webhooks are unavailable." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing Stripe signature." }, { status: 400 });

  try {
    const result = verifySandboxStripeEvent(Buffer.from(await request.arrayBuffer()), signature, secret);
    if (result.status === "wrong_mode") return Response.json({ error: "Expected a Stripe sandbox event." }, { status: 400 });
    if (result.status === "ignored") return Response.json({ received: true, ignored: true });
    if (result.status !== "accepted") return Response.json({ error: "Invalid Stripe webhook." }, { status: 400 });

    const pool = databasePool();
    if (!pool) return Response.json({ error: "Stripe event storage is unavailable." }, { status: 503 });
    const queued = await enqueueStripeEvent(pool, result.event);
    after(async () => {
      const stripe = stripeSandboxClient();
      if (stripe) await processStripeInbox(pool, stripe, result.event.id);
    });
    return Response.json({ received: true, queued, duplicate: !queued }, { status: queued ? 202 : 200 });
  } catch (error) {
    console.error("Stripe webhook intake failed", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "Stripe event storage is temporarily unavailable." }, { status: 503 });
  }
}
