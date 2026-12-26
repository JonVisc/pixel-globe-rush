import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { isJsonRequest, validDraftRevision } from "@/lib/drawing-http";

test("draft revisions fit a nonnegative PostgreSQL integer", () => {
  assert.ok(validDraftRevision(0));
  assert.ok(validDraftRevision(2147483647));
  for (const value of [-1, 2147483648, 1.5, "1", null, undefined]) {
    assert.equal(validDraftRevision(value), false);
  }
});

test("JSON requests accept media type parameters and reject other content types", () => {
  const request = (type: string) => new NextRequest("http://localhost", { headers: { "Content-Type": type } });
  assert.ok(isJsonRequest(request("application/json; charset=utf-8")));
  assert.equal(isJsonRequest(request("text/plain")), false);
  assert.equal(isJsonRequest(new NextRequest("http://localhost")), false);
});
