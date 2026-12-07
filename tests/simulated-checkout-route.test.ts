import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { DELETE, PATCH, POST } from "@/app/api/drawing/simulated-checkout/route";

test("simulated checkout stays unavailable in production even if its flag is set", async (t) => {
  const original = process.env;
  process.env = { ...original, NODE_ENV: "production", PIXEL_DRAWING_MOCK: "0", PIXEL_SIMULATED_CHECKOUT: "1" };
  t.after(() => { process.env = original; });
  for (const [method, handler] of [["POST", POST], ["PATCH", PATCH], ["DELETE", DELETE]] as const) {
    const response = await handler(new NextRequest("http://localhost/api/drawing/simulated-checkout", { method }));
    assert.equal(response.status, 404);
  }
});
