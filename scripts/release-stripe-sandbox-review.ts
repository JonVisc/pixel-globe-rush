import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { databasePool } from "../lib/postgres";
import { stripeSandboxClient } from "../lib/stripe-checkout";
import { releaseSandboxStripeReview } from "../lib/stripe-review-release";

async function main() {
  const [id, operator, ...rest] = process.argv.slice(2);
  if (!id || !operator || rest.length) {
    throw new Error("Usage: pnpm run stripe:sandbox:release <refund-or-dispute-id> <operator>");
  }
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  if (process.env.VERCEL_ENV === "production") throw new Error("Sandbox reviews cannot be released in Production.");
  const stripe = stripeSandboxClient();
  if (!stripe) throw new Error("Set STRIPE_SECRET_KEY to the Stripe sandbox key.");
  const pool = databasePool();
  if (!pool) throw new Error("Set DATABASE_URL to the staging database.");
  try {
    const count = await releaseSandboxStripeReview(pool, stripe, id, operator);
    console.info(count ? `Released ${count} sandbox pixels and recorded the operator.` : "This sandbox review was already released.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  if (error instanceof Error && (error.name.startsWith("Stripe") || "code" in error)) {
    console.error("Sandbox review could not be released.", error.name);
  } else {
    console.error(error instanceof Error ? error.message : "Sandbox review could not be released.");
  }
  process.exitCode = 1;
});
