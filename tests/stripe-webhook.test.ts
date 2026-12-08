import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { Pool } from "pg";
import Stripe from "stripe";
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

test("concurrent deliveries queue a single durable record without publishing pixels", {
  skip: !process.env.TEST_DATABASE_URL && "Set TEST_DATABASE_URL to exercise PostgreSQL"
}, async (t) => {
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

  const { body, signature } = signedEvent();
  const result = verifySandboxStripeEvent(body, signature, secret);
  assert.equal(result.status, "accepted");
  const queued = await Promise.all(Array.from({ length: 6 }, () => enqueueStripeEvent(pool, result.event)));
  assert.equal(queued.filter(Boolean).length, 1);
  assert.deepEqual((await pool.query("SELECT event_id, object_id, status FROM stripe_webhook_events")).rows,
    [{ event_id: "evt_fixture", object_id: "pi_fixture", status: "pending" }]);
  assert.equal((await pool.query("SELECT 1 FROM pixel_claims")).rowCount, 0);
});
