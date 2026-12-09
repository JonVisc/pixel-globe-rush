import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { databasePool } from "../lib/postgres";
import { stripeClient } from "../lib/stripe-checkout";
import { releaseStripeReview } from "../lib/stripe-review-release";

async function main() {
  const [mode, id, operator, ...rest] = process.argv.slice(2);
  if ((mode !== "sandbox" && mode !== "live") || !id || !operator || rest.length) {
    throw new Error("Usage: pnpm run stripe:<sandbox|live>:release <refund-or-dispute-id> <operator>");
  }
  const livemode = mode === "live";
  if (!livemode && existsSync(".env.local")) loadEnvFile(".env.local");
  if (!livemode && process.env.VERCEL_ENV === "production") throw new Error("Sandbox reviews cannot be released in Production.");
  const stripe = stripeClient(livemode);
  if (!stripe) throw new Error(`Set STRIPE_SECRET_KEY to the Stripe ${mode} key.`);
  const pool = databasePool();
  if (!pool) throw new Error(`Set DATABASE_URL to the ${livemode ? "production" : "staging"} database.`);
  try {
    const count = await releaseStripeReview(pool, { stripe, livemode }, id, operator);
    console.info(count ? `Released ${count} ${mode} pixels and recorded the operator.` : "This review was already released.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  if (error instanceof Error && (error.name.startsWith("Stripe") || "code" in error)) {
    console.error("Stripe review could not be released.", error.name);
  } else {
    console.error(error instanceof Error ? error.message : "Stripe review could not be released.");
  }
  process.exitCode = 1;
});
