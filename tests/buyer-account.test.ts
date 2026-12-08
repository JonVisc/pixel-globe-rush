import assert from "node:assert/strict";
import { test } from "node:test";
import { ClerkProvider } from "@clerk/nextjs";
import { isValidElement } from "react";
import { BuyerAccountProvider } from "@/components/BuyerAccount";
import { buyerPublishableKey } from "@/lib/buyer-auth";

test("the buyer account passes Clerk the server's publishable key without a client environment key", (t) => {
  const previousEnv = process.env;
  process.env = { ...previousEnv };
  t.after(() => { process.env = previousEnv; });

  const publishableKey = "pk_test_buyer_account_fixture";
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = publishableKey;
  process.env.CLERK_SECRET_KEY = "sk_test_buyer_account_fixture";
  const keyFromServer = buyerPublishableKey();

  delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  delete process.env.CLERK_SECRET_KEY;
  const provider = BuyerAccountProvider({ publishableKey: keyFromServer, children: "Globe" });

  assert.ok(isValidElement<{ publishableKey?: string }>(provider));
  assert.equal(provider.type, ClerkProvider);
  assert.equal(provider.props.publishableKey, publishableKey);
  assert.equal(Object.hasOwn(provider.props, "secretKey"), false);
});

test("the buyer account keeps Clerk UI enabled for the signed-in user button", () => {
  const provider = BuyerAccountProvider({ publishableKey: "pk_test_buyer_account_fixture", children: "Globe" });

  assert.ok(isValidElement<{ prefetchUI?: boolean }>(provider));
  assert.equal(provider.type, ClerkProvider);
  assert.notEqual(provider.props.prefetchUI, false);
});
