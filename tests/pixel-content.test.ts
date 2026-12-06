import assert from "node:assert/strict";
import { test } from "node:test";
import { parseContentEdit } from "@/lib/pixel-content";
import { COLUMNS, ROWS } from "@/lib/pixel-grid";

test("pixel content normalizes shared statements and URLs and sorts unique selections", () => {
  assert.deepEqual(parseContentEdit({
    indices: [12, 3, 12], statement: "  Along the coast  ", websiteUrl: " https://EXAMPLE.COM "
  }), {
    indices: [3, 12], content: { statement: "Along the coast", websiteUrl: "https://example.com/" }
  });
  assert.deepEqual(parseContentEdit({ indices: [0], statement: " ", websiteUrl: "" }), { indices: [0], content: null });
});

test("pixel content rejects unsupported URLs, overlong statements and invalid pixel indices", () => {
  const edit = { indices: [0], statement: "Welcome", websiteUrl: "" };
  for (const websiteUrl of ["javascript:alert(1)", "data:text/html,test", "https://user:pass@example.com", "example.com",
    "https://example.com/" + "x".repeat(501)]) {
    assert.equal(parseContentEdit({ ...edit, websiteUrl }), null);
  }
  assert.equal(parseContentEdit({ ...edit, statement: "x".repeat(281) }), null);
  assert.equal(parseContentEdit({ ...edit, indices: [COLUMNS * ROWS] }), null);
  assert.equal(parseContentEdit({ ...edit, indices: [] }), null);
});
