import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Pool } from "pg";
import Stripe from "stripe";
import { cancelCheckout, startCheckout } from "@/lib/checkout-store";
import { linkDrawingOwner } from "@/lib/drawing-owner";
import { getDraft, listConfirmedPixels, saveDraft } from "@/lib/drawing-store";
import type { PixelEntry } from "@/lib/drawing";
import { COLUMNS } from "@/lib/pixel-grid";
import type { StripeConnection } from "@/lib/stripe-checkout";
import { stripeCheckoutOrder, openStripeSession, reconcileStripeCheckout, stripePayments, stripeCheckoutMode, stripeConnection, stripeErrorDetails } from "@/lib/stripe-checkout";
import { processStripeInbox } from "@/lib/stripe-worker";
import { releaseStripeReview } from "@/lib/stripe-review-release";
import { enqueueStripeEvent, verifyStripeEvent } from "@/lib/stripe-webhook";

const secret = "whsec_stripe_webhook_test_fixture";
const fixture = {
  object: "event", id: "evt_fixture", type: "payment_intent.succeeded", livemode: false,
  data: { object: { id: "pi_fixture", object: "payment_intent", status: "succeeded" } }
};

function signedEvent(event = fixture) {
  const payload = JSON.stringify(event);
  return { body: Buffer.from(payload), signature: Stripe.webhooks.generateTestHeaderString({ payload, secret }) };
}

test("checkout identifies Stripe SDK errors by type and excludes the raw message", () => {
  const error = new Stripe.errors.StripePermissionError({
    message: "Provider response with potentially sensitive details",
    statusCode: 403, requestId: "req_fixture"
  });
  assert.equal(error.name, "Error");
  assert.deepEqual(stripeErrorDetails(error), {
    type: "StripePermissionError", status: 403, code: undefined, param: undefined, requestId: "req_fixture"
  });
  assert.equal(stripeErrorDetails(new Error("Database connection timed out")), undefined);
});

test("Stripe verification accepts the original bytes and rejects altered bodies or wrong secrets", () => {
  const { body, signature } = signedEvent();
  assert.deepEqual(verifyStripeEvent(body, signature, secret, false), {
    status: "accepted", event: { id: "evt_fixture", type: "payment_intent.succeeded", objectId: "pi_fixture", livemode: false }
  });
  assert.equal(verifyStripeEvent(Buffer.concat([body, Buffer.from("\n")]), signature, secret, false).status, "invalid");
  assert.equal(verifyStripeEvent(body, signature, "whsec_wrong", false).status, "invalid");
  const expired = Stripe.webhooks.generateTestHeaderString({ payload: body.toString(), secret, timestamp: 1 });
  assert.equal(verifyStripeEvent(body, expired, secret, false).status, "invalid");
});

test("the sandbox callback rejects live events and ignores unrelated sandbox events", () => {
  const live = signedEvent({ ...fixture, livemode: true });
  assert.equal(verifyStripeEvent(live.body, live.signature, secret, false).status, "wrong_mode");
  assert.equal(verifyStripeEvent(live.body, live.signature, secret, true).status, "accepted");
  const sandbox = signedEvent();
  assert.equal(verifyStripeEvent(sandbox.body, sandbox.signature, secret, true).status, "wrong_mode");
  const unrelated = signedEvent({ ...fixture, type: "payment_intent.created" });
  assert.equal(verifyStripeEvent(unrelated.body, unrelated.signature, secret, false).status, "ignored");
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
  const result = verifyStripeEvent(body, signature, secret, false);
  assert.equal(result.status, "accepted");
  const queued = await Promise.all(Array.from({ length: 6 }, () => enqueueStripeEvent(pool, result.event)));
  assert.equal(queued.filter(Boolean).length, 1);
  assert.deepEqual((await pool.query("SELECT event_id, object_id, status FROM stripe_webhook_events")).rows,
    [{ event_id: "evt_fixture", object_id: "pi_fixture", status: "pending" }]);
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);
});

function stripeFixture(livemode: boolean) {
  const prefix = livemode ? "cs_live_" : "cs_test_";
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
        assert.equal(params.managed_payments?.enabled, false);
        assert.deepEqual(params.allowed_payment_method_types, ["card"]);
        assert.equal(params.payment_intent_data?.capture_method, "manual");
        assert.equal(params.metadata?.pixel_globe_rush_attempt, params.payment_intent_data?.metadata?.pixel_globe_rush_attempt);
        assert.equal(params.consent_collection?.terms_of_service, livemode ? "required" : undefined);
        if (livemode) assert.ok(params.metadata?.pixel_globe_rush_terms);
        const id = `${prefix}${createCount}`;
        const line = params.line_items![0];
        const session = { id, livemode, mode: "payment", status: "open", currency: "usd",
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
      livemode, evidence_details: { due_by: null }
    }), list: async () => ({ data: [], has_more: false }) }
  } as unknown as Stripe;
  function authorize(number: number) {
    const session = sessions.get(`${prefix}${number}`)!;
    const id = `pi_${number}`;
    session.payment_intent = id;
    session.status = "complete";
    session.consent = livemode ? { terms_of_service: "accepted", promotions: null } : null;
    const intent = {
      id, status: "requires_capture", livemode, metadata: session.metadata, capture_method: "manual",
      currency: "usd", amount: session.amount_total, amount_capturable: session.amount_total, amount_received: 0
    } as Stripe.PaymentIntent;
    intents.set(id, intent);
    return intent;
  }
  return { stripe, authorize, sessions, counts: () => ({ createCount, captureCount, cancelCount }),
    interruptCapture: () => { loseCaptureResponse = true; } };
}

async function sendEvent(pool: Pool, connection: StripeConnection, id: string, type: string, objectId: string) {
  assert.equal(await enqueueStripeEvent(pool, { id, type, objectId, livemode: connection.livemode }), true);
  assert.equal(await processStripeInbox(pool, connection, id), true);
}

test("Stripe checkout separates deployment modes and requires an explicit live opt-in", (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const name of ["VERCEL_ENV", "STRIPE_SANDBOX_CHECKOUT", "STRIPE_LIVE_CHECKOUT", "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET", "PIXEL_DRAWING_MOCK", "PIXEL_SIMULATED_CHECKOUT"]) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });
  delete process.env.PIXEL_DRAWING_MOCK;
  delete process.env.PIXEL_SIMULATED_CHECKOUT;
  delete process.env.STRIPE_LIVE_CHECKOUT;
  process.env.STRIPE_SANDBOX_CHECKOUT = "1";
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixture";
  process.env.VERCEL_ENV = "preview";
  assert.equal(stripeCheckoutMode(), "sandbox");
  process.env.STRIPE_SECRET_KEY = "rk_test_fixture";
  assert.equal(stripeCheckoutMode(), "sandbox");
  assert.equal(stripeConnection()?.livemode, false);
  process.env.VERCEL_ENV = "production";
  assert.equal(stripeCheckoutMode(), undefined);
  process.env.STRIPE_SECRET_KEY = "sk_live_fixture";
  assert.equal(stripeCheckoutMode(), "paused");
  process.env.STRIPE_LIVE_CHECKOUT = "1";
  assert.equal(stripeCheckoutMode(), "live");
  process.env.STRIPE_SECRET_KEY = "rk_live_fixture";
  assert.equal(stripeCheckoutMode(), "live");
  assert.equal(stripeConnection()?.livemode, true);
  delete process.env.STRIPE_WEBHOOK_SECRET;
  assert.equal(stripeCheckoutMode(), undefined);
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixture";
  process.env.VERCEL_ENV = "preview";
  assert.equal(stripeCheckoutMode(), undefined);
  assert.equal(stripeConnection(), null);
});

test("checkout recovers a legacy idempotency key without creating a duplicate session", postgresRequired, async (t) => {
  for (const original of ["rejected", "created", "unknown"] as const) {
    await t.test(original, async (scenario) => {
      const pool = await isolatedDatabase(scenario);
      const fake = stripeFixture(true);
      const connection = { stripe: fake.stripe, livemode: true };
      const buyer = { owner: randomUUID() };
      await saveDraft(pool, buyer.owner, [[389 * COLUMNS + 1490, "#ff8b38"]], 0);
      const order = await startCheckout(pool, stripePayments(pool, connection), buyer, randomUUID(), 1);
      const key = `pgr:session:${order.id}`;
      const keys: (string | undefined)[] = [];
      const create = fake.stripe.checkout.sessions.create.bind(fake.stripe.checkout.sessions);
      let originalParams: Stripe.Checkout.SessionCreateParams | undefined;
      Object.assign(fake.stripe.checkout.sessions, {
        async create(params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) {
          keys.push(options.idempotencyKey);
          const { managed_payments, ...legacyParams } = params;
          if (options.idempotencyKey !== key) {
            assert.deepEqual(params, { ...originalParams, managed_payments: { enabled: false } });
            return create(params, options);
          }
          if (managed_payments) {
            originalParams = legacyParams;
            if (original === "created") await create(params, options);
            throw new Stripe.errors.StripeIdempotencyError({ type: "idempotency_error", message: "The parameters changed" });
          }
          assert.deepEqual(params, originalParams);
          if (original === "created") return fake.sessions.get("cs_live_1");
          if (original === "unknown") {
            throw new Stripe.errors.StripeConnectionError({ message: "Stripe connection timed out" });
          }
          throw new Stripe.errors.StripeInvalidRequestError({
            message: "allowed_payment_method_types cannot be used with Managed Payments, which is enabled by default on your account.",
            requestId: "req_fixture"
          });
        }
      });

      const open = () => openStripeSession(pool, connection, order, "https://www.pixelgloberush.com");
      if (original === "unknown") {
        await assert.rejects(open(), Stripe.errors.StripeConnectionError);
        assert.deepEqual(keys, [key, key]);
        assert.equal(fake.counts().createCount, 0);
        return;
      }
      const url = await open();
      assert.equal(url, "https://checkout.stripe.com/cs_live_1");
      assert.equal(await open(), url);
      assert.deepEqual(keys, original === "rejected" ? [key, key, `${key}:direct-payments`] : [key, key]);
      assert.equal(fake.counts().createCount, 1);
    });
  }
});

test("sign-in preserves both drafts while the account cancels an unlinked Stripe checkout", postgresRequired, async (t) => {
  const pool = await isolatedDatabase(t);
  const fake = stripeFixture(true);
  const connection = { stripe: fake.stripe, livemode: true };
  const provider = stripePayments(pool, connection);
  const subject = "clerk:existing-checkout";
  const account = await linkDrawingOwner(pool, subject, undefined);
  const buyer = { owner: account.id, subject };
  const guest = randomUUID();
  const pixel = 389 * COLUMNS + 1490;
  const accountPixels: PixelEntry[] = [[pixel, "#ff8b38"]];
  const guestPixels: PixelEntry[] = [[pixel + 1, "#63c9f4"]];
  await saveDraft(pool, buyer.owner, accountPixels, 0, subject);
  await saveDraft(pool, guest, guestPixels, 0);
  const attempt = await startCheckout(pool, provider, buyer, randomUUID(), 1);

  assert.deepEqual(await linkDrawingOwner(pool, subject, guest), { ...account, draftLinkPending: true });
  assert.deepEqual((await getDraft(pool, guest)).pixels, guestPixels);
  assert.deepEqual((await getDraft(pool, buyer.owner, subject)).pixels, accountPixels);
  assert.equal((await cancelCheckout(pool, provider, buyer, attempt.id)).status, "cancelled");
  assert.equal(await openStripeSession(pool, connection, attempt, "https://www.pixelgloberush.com"), null);
  assert.equal(fake.counts().createCount, 0);

  assert.deepEqual(await linkDrawingOwner(pool, subject, guest), account);
  assert.deepEqual((await getDraft(pool, buyer.owner, subject)).pixels, [...accountPixels, ...guestPixels]);
  assert.deepEqual((await getDraft(pool, guest)).pixels, []);
});

test("Stripe reconciles a lost capture response, cancels an overlapping authorization, and retains reviewed pixels", postgresRequired, async (t) => {
  const pool = await isolatedDatabase(t);
  const fake = stripeFixture(false);
  const connection = { stripe: fake.stripe, livemode: false };
  const provider = stripePayments(pool, connection);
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
  const firstUrl = await openStripeSession(pool, connection, a, origin);
  assert.equal(await openStripeSession(pool, connection, a, origin), firstUrl);
  assert.ok(await openStripeSession(pool, connection, b, origin));
  assert.equal(fake.counts().createCount, 2);
  assert.equal((await reconcileStripeCheckout(pool, connection, a.id)).status, "pending");

  const declined = fake.authorize(1);
  declined.status = "requires_payment_method";
  fake.sessions.get("cs_test_1")!.status = "open";
  await sendEvent(pool, connection, "evt_declined_retry", "payment_intent.payment_failed", "pi_1");
  assert.equal((await getDraft(pool, first.owner)).drawing?.state, "checkout");
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);

  const intent = fake.authorize(1);
  intent.amount_capturable = 100;
  assert.equal((await reconcileStripeCheckout(pool, connection, a.id)).status, "pending");
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);
  intent.amount_capturable = 200;
  fake.interruptCapture();
  await sendEvent(pool, connection, "evt_authorized", "payment_intent.amount_capturable_updated", "pi_1");
  assert.equal((await getDraft(pool, first.owner)).drawing?.state, "securing");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);

  fake.authorize(2);
  await sendEvent(pool, connection, "evt_overlap", "checkout.session.completed", "cs_test_2");
  assert.deepEqual((await getDraft(pool, second.owner)).pixels, overlapping);
  assert.equal((await getDraft(pool, second.owner)).drawing?.state, "released");

  await sendEvent(pool, connection, "evt_captured", "payment_intent.succeeded", "pi_1");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  assert.deepEqual((await getDraft(pool, first.owner)).pixels, []);
  assert.equal(await processStripeInbox(pool, connection, "evt_captured"), false);
  await pool.query("UPDATE stripe_webhook_events SET available_at = clock_timestamp() WHERE event_id = 'evt_authorized'");
  assert.equal(await processStripeInbox(pool, connection, "evt_authorized"), true);
  assert.deepEqual(fake.counts(), { captureCount: 1, cancelCount: 1, createCount: 2 });

  await sendEvent(pool, connection, "evt_refund_failed", "refund.failed", "re_failed");
  await sendEvent(pool, connection, "evt_partial_refund", "refund.updated", "re_partial");
  await sendEvent(pool, connection, "evt_full_refund", "refund.updated", "re_full");
  await sendEvent(pool, connection, "evt_won", "charge.dispute.closed", "dp_won");
  assert.deepEqual((await pool.query(`SELECT stripe_object_id AS id, disposition FROM stripe_payment_reviews ORDER BY stripe_object_id`)).rows,
    [{ id: "dp_won", disposition: "retain" }, { id: "re_failed", disposition: "retain" },
      { id: "re_full", disposition: "open" }, { id: "re_partial", disposition: "open" }]);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  await assert.rejects(releaseStripeReview(pool, connection, "re_partial", "test operator"), /settled full reversal/);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  assert.equal(await releaseStripeReview(pool, connection, "re_full", "test operator"), 2);
  assert.equal(await releaseStripeReview(pool, connection, "re_full", "test operator"), 0);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);
  assert.deepEqual((await pool.query(`SELECT disposition, reviewed_by FROM stripe_payment_reviews WHERE stripe_object_id = 're_full'`)).rows,
    [{ disposition: "released", reviewed_by: "test operator" }]);
});


test("live checkout verifies terms, isolates inbox events by mode, and publishes exactly once", postgresRequired, async (t) => {
  const pool = await isolatedDatabase(t);
  const fake = stripeFixture(true);
  const connection = { stripe: fake.stripe, livemode: true };
  const buyer = { owner: randomUUID() };
  const pixel = 389 * COLUMNS + 1490;
  const selection: PixelEntry[] = [[pixel, "#ff8b38"], [pixel + 1, "#ff8b38"]];
  await saveDraft(pool, buyer.owner, selection, 0);
  const attempt = await startCheckout(pool, stripePayments(pool, connection), buyer, randomUUID(), 1);
  assert.equal(await stripeCheckoutOrder(pool, attempt.id, false), undefined);
  assert.match((await openStripeSession(pool, connection, attempt, "https://pixelgloberush.com"))!, /cs_live_/);
  fake.authorize(1);
  const session = fake.sessions.get("cs_live_1")!;
  const consent = session.consent;
  session.consent = null;
  await assert.rejects(reconcileStripeCheckout(pool, connection, attempt.id), /Stripe has not confirmed/);
  assert.equal(fake.counts().captureCount, 0);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);
  session.consent = consent;

  const event = { id: "evt_mode_fixture", type: "payment_intent.amount_capturable_updated", objectId: "pi_1" };
  assert.equal(await enqueueStripeEvent(pool, { ...event, livemode: false }), true);
  await sendEvent(pool, connection, event.id, event.type, event.objectId);
  assert.equal(await processStripeInbox(pool, connection, event.id), false);
  assert.equal(fake.counts().captureCount, 1);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  assert.deepEqual((await pool.query("SELECT livemode, status FROM stripe_webhook_events ORDER BY livemode")).rows,
    [{ livemode: false, status: "pending" }, { livemode: true, status: "processed" }]);
  assert.deepEqual((await pool.query(
    "SELECT provider, livemode FROM payment_attempts JOIN stripe_checkouts ON payment_attempt_id = id")).rows,
    [{ provider: "stripe_live", livemode: true }]);

  await sendEvent(pool, connection, "evt_live_refund", "refund.updated", "re_full");
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, selection);
  assert.equal(await releaseStripeReview(pool, connection, "re_full", "test operator"), 2);
  assert.deepEqual((await listConfirmedPixels(pool, -1)).pixels, []);
});
