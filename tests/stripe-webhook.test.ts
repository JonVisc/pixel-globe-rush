import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import Stripe from "stripe";
import { startCheckout } from "@/lib/checkout-store";
import { getDraft, listConfirmedPixels, saveDraft } from "@/lib/drawing-store";
import type { PixelEntry } from "@/lib/drawing";
import { COLUMNS } from "@/lib/pixel-grid";
import { openStripeSession, reconcileStripeCheckout, stripePayments, stripeCheckoutEnabled } from "@/lib/stripe-checkout";
import { processStripeInbox } from "@/lib/stripe-worker";
import { releaseSandboxStripeReview } from "@/lib/stripe-review-release";
import { enqueueStripeEvent, verifySandboxStripeEvent } from "@/lib/stripe-webhook";

const secret = "whsec_stripe_webhook_test_fixture";
const fixture = {
  object: "event", id: "evt_fixture", type: "payment_intent.succeeded", livemode: false,
  data: { object: { id: "pi_fixture", object: "payment_intent", status: "succeeded" } }
};

function signedEvent(event = fixture) {
  const payload = JSON.stringify(event);
  return { body: Buffer.from(payload), signature: Stripe.webhooks.generateTestHeaderString({ payload, secret }) };
}

test("Stripe verification accepts the original bytes and rejects altered bodies or wrong secrets", () => {
  const { body, signature } = signedEvent();
  assert.deepEqual(verifySandboxStripeEvent(body, signature, secret), {
    status: "accepted", event: { id: "evt_fixture", type: "payment_intent.succeeded", objectId: "pi_fixture", livemode: false }
  });
  assert.equal(verifySandboxStripeEvent(Buffer.concat([body, Buffer.from("\n")]), signature, secret).status, "invalid");
  assert.equal(verifySandboxStripeEvent(body, signature, "whsec_wrong").status, "invalid");
  const expired = Stripe.webhooks.generateTestHeaderString({ payload: body.toString(), secret, timestamp: 1 });
  assert.equal(verifySandboxStripeEvent(body, expired, secret).status, "invalid");
});

test("the sandbox callback rejects live events and ignores unrelated sandbox events", () => {
  const live = signedEvent({ ...fixture, livemode: true });
  assert.equal(verifySandboxStripeEvent(live.body, live.signature, secret).status, "wrong_mode");
  const unrelated = signedEvent({ ...fixture, type: "payment_intent.created" });
  assert.equal(verifySandboxStripeEvent(unrelated.body, unrelated.signature, secret).status, "ignored");
});

const postgresRequired = { skip: !process.env.TEST_DATABASE_URL && "Set TEST_DATABASE_URL to exercise PostgreSQL" };

async function isolatedDatabase(t: TestContext) {
  const connectionString = process.env.TEST_DATABASE_URL;
  const admin = new Pool({ connectionString });
  const schema = `stripe_inbox_${randomUUID().replaceAll("-", "")}`;
  const pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  t.after(async () => {
    await pool.end();
    try { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { await admin.end(); }
  });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter((entry) => entry.endsWith(".sql")).sort()) {
    await pool.query(await readFile(new URL(name, migrations), "utf8"));
  }

  return pool;
}

test("concurrent deliveries queue a single durable record without publishing pixels", postgresRequired, async (t) => {
  const pool = await isolatedDatabase(t);
  const { body, signature } = signedEvent();
  const result = verifySandboxStripeEvent(body, signature, secret);
  assert.equal(result.status, "accepted");
  const queued = await Promise.all(Array.from({ length: 6 }, () => enqueueStripeEvent(pool, result.event)));
  assert.equal(queued.filter(Boolean).length, 1);
  assert.deepEqual((await pool.query("SELECT event_id, object_id, status FROM stripe_webhook_events")).rows,
    [{ event_id: "evt_fixture", object_id: "pi_fixture", status: "pending" }]);
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);
});

function stripeFixture() {
  const sessions = new Map<string, Stripe.Checkout.Session>();
  const intents = new Map<string, Stripe.PaymentIntent>();
  let createCount = 0;
  let captureCount = 0;
  let cancelCount = 0;
  let loseCaptureResponse = false;
  const stripe = {
    checkout: { sessions: {
      create: async (params: Stripe.Checkout.SessionCreateParams) => {
        createCount++;
        assert.deepEqual(params.allowed_payment_method_types, ["card"]);
        assert.equal(params.payment_intent_data?.capture_method, "manual");
        assert.deepEqual(params.metadata, params.payment_intent_data?.metadata);
        const id = `cs_test_${createCount}`;
        const line = params.line_items![0];
        const session = { id, livemode: false, mode: "payment", status: "open", currency: "usd",
          amount_total: line.price_data!.unit_amount! * line.quantity!, metadata: params.metadata,
          payment_intent: null, url: `https://checkout.stripe.com/${id}` } as Stripe.Checkout.Session;
        sessions.set(id, session);
        return session;
      },
      retrieve: async (id: string, params?: Stripe.Checkout.SessionRetrieveParams) => {
        const session = sessions.get(id)!;
        const intent = session.payment_intent as string | null;
        return { ...session, payment_intent: intent && params?.expand?.includes("payment_intent") ? { ...intents.get(intent)! } : intent };
      },
      list: async ({ payment_intent }: Stripe.Checkout.SessionListParams) => ({
        data: [...sessions.values()].filter((session) => session.payment_intent === payment_intent)
      })
    } },
    paymentIntents: {
      retrieve: async (id: string) => ({ ...intents.get(id)! }),
      capture: async (id: string, params: Stripe.PaymentIntentCaptureParams, options: Stripe.RequestOptions) => {
        const intent = intents.get(id)!;
        assert.equal(options.idempotencyKey, `pgr:capture:${intent.metadata.pixel_globe_rush_attempt}`);
        assert.equal(params.amount_to_capture, intent.amount);
        if (intent.status !== "succeeded") captureCount++;
        intent.status = "succeeded";
        intent.amount_received = intent.amount;
        intent.latest_charge = `ch_${id}`;
        if (loseCaptureResponse) {
          loseCaptureResponse = false;
          throw new Error("Interrupted capture response");
        }
        return intent;
      },
      cancel: async (id: string) => {
        const intent = intents.get(id)!;
        assert.equal(intent.status, "requires_capture");
        intent.status = "canceled";
        cancelCount++;
        return intent;
      }
    },
    refunds: { retrieve: async (id: string) => ({
      payment_intent: "pi_1", charge: "ch_pi_1", id, currency: "usd", amount: id === "re_full" ? 200 : 100,
      status: id === "re_failed" ? "failed" : "succeeded"
    }) },
    disputes: { retrieve: async (id: string) => ({
      payment_intent: "pi_1", id, currency: "usd", amount: 100, status: "won",
      livemode: false, evidence_details: { due_by: null }
    }), list: async () => ({ data: [], has_more: false }) }
  } as unknown as Stripe;
  function authorize(number: number) {
    const session = sessions.get(`cs_test_${number}`)!;
    const id = `pi_${number}`;
    session.payment_intent = id;
    session.status = "complete";
    const intent = {
      id, status: "requires_capture", livemode: false, metadata: session.metadata, capture_method: "manual",
      currency: "usd", amount: session.amount_total, amount_capturable: session.amount_total, amount_received: 0
    } as Stripe.PaymentIntent;
    intents.set(id, intent);
    return intent;
  }
  return { stripe, authorize, sessions, counts: () => ({ createCount, captureCount, cancelCount }),
    interruptCapture: () => { loseCaptureResponse = true; } };
}

async function sendEvent(pool: Pool, stripe: Stripe, id: string, type: string, objectId: string) {
  assert.equal(await enqueueStripeEvent(pool, { id, type, objectId, livemode: false }), true);
  assert.equal(await processStripeInbox(pool, stripe, id), true);
}

test("Stripe checkout stays disabled in Vercel Production and requires both sandbox credentials", (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const name of ["VERCEL_ENV", "STRIPE_SANDBOX_CHECKOUT", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });
  process.env.STRIPE_SANDBOX_CHECKOUT = "1";
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixture";
  process.env.VERCEL_ENV = "preview";
  assert.equal(stripeCheckoutEnabled(), true);
  process.env.VERCEL_ENV = "production";
  assert.equal(stripeCheckoutEnabled(), false);
  process.env.VERCEL_ENV = "preview";
  process.env.STRIPE_SECRET_KEY = "sk_live_fixture";
  assert.equal(stripeCheckoutEnabled(), false);
});

test("Stripe reconciles a lost capture response, cancels an overlapping authorization, and retains reviewed pixels", postgresRequired, async (t) => {
  const pool = await isolatedDatabase(t);
  const fake = stripeFixture();
  const provider = stripePayments(pool, fake.stripe);
  const first = { owner: randomUUID() };
  const second = { owner: randomUUID() };
  const pixel = 389 * COLUMNS + 1490;
  const select = (...indices: number[]): PixelEntry[] => indices.map((index) => [index, "#ff8b38"]);
  const selection = select(pixel, pixel + 1);
  const overlapping = select(pixel + 1, pixel + 2);
  await saveDraft(pool, first.owner, selection, 0);
  await saveDraft(pool, second.owner, overlapping, 0);
  const a = await startCheckout(pool, provider, first, randomUUID(), 1);
  const b = await startCheckout(pool, provider, second, randomUUID(), 1);
  const origin = "https://preview.pixel-globe-rush.example";
  const firstUrl = await openStripeSession(pool, fake.stripe, a, origin);
  assert.equal(await openStripeSession(pool, fake.stripe, a, origin), firstUrl);
  assert.ok(await openStripeSession(pool, fake.stripe, b, origin));
  assert.equal(fake.counts().createCount, 2);
  assert.equal((await reconcileStripeCheckout(pool, fake.stripe, a.id)).status, "pending");

  const declined = fake.authorize(1);
  declined.status = "requires_payment_method";
  fake.sessions.get("cs_test_1")!.status = "open";
  await sendEvent(pool, fake.stripe, "evt_declined_retry", "payment_intent.payment_failed", "pi_1");
  assert.equal((await getDraft(pool, first.owner)).drawing?.state, "checkout");
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);

  const intent = fake.authorize(1);
  intent.amount_capturable = 100;
  assert.equal((await reconcileStripeCheckout(pool, fake.stripe, a.id)).status, "pending");
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);
  intent.amount_capturable = 200;
  fake.interruptCapture();
  await sendEvent(pool, fake.stripe, "evt_authorized", "payment_intent.amount_capturable_updated", "pi_1");
  assert.equal((await getDraft(pool, first.owner)).drawing?.state, "securing");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);

  fake.authorize(2);
  await sendEvent(pool, fake.stripe, "evt_overlap", "checkout.session.completed", "cs_test_2");
  assert.deepEqual((await getDraft(pool, second.owner)).pixels, overlapping);
  assert.equal((await getDraft(pool, second.owner)).drawing?.state, "released");

  await sendEvent(pool, fake.stripe, "evt_captured", "payment_intent.succeeded", "pi_1");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  assert.deepEqual((await getDraft(pool, first.owner)).pixels, []);
  assert.equal(await processStripeInbox(pool, fake.stripe, "evt_captured"), false);
  await pool.query("UPDATE stripe_webhook_events SET available_at = clock_timestamp() WHERE event_id = 'evt_authorized'");
  assert.equal(await processStripeInbox(pool, fake.stripe, "evt_authorized"), true);
  assert.deepEqual(fake.counts(), { captureCount: 1, cancelCount: 1, createCount: 2 });

  await sendEvent(pool, fake.stripe, "evt_refund_failed", "refund.failed", "re_failed");
  await sendEvent(pool, fake.stripe, "evt_partial_refund", "refund.updated", "re_partial");
  await sendEvent(pool, fake.stripe, "evt_full_refund", "refund.updated", "re_full");
  await sendEvent(pool, fake.stripe, "evt_won", "charge.dispute.closed", "dp_won");
  assert.deepEqual((await pool.query(`SELECT stripe_object_id AS id, disposition FROM stripe_payment_reviews ORDER BY stripe_object_id`)).rows,
    [{ id: "dp_won", disposition: "retain" }, { id: "re_failed", disposition: "retain" },
      { id: "re_full", disposition: "open" }, { id: "re_partial", disposition: "open" }]);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  await assert.rejects(releaseSandboxStripeReview(pool, fake.stripe, "re_partial", "test operator"), /settled full reversal/);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  assert.equal(await releaseSandboxStripeReview(pool, fake.stripe, "re_full", "test operator"), 2);
  assert.equal(await releaseSandboxStripeReview(pool, fake.stripe, "re_full", "test operator"), 0);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);
  assert.deepEqual((await pool.query(`SELECT disposition, reviewed_by FROM stripe_payment_reviews WHERE stripe_object_id = 're_full'`)).rows,
    [{ disposition: "released", reviewed_by: "test operator" }]);
});
