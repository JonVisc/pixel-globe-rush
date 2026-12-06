import assert from "node:assert/strict";
import { test } from "node:test";
import { globeOrigin } from "@/lib/globe-origin";

test("the request country takes priority over regional browser languages", () => {
  const brazil = globeOrigin("br", "ja-JP");
  assert(brazil && brazil.lat < 0 && brazil.lng < -40);
  assert.deepEqual(brazil, globeOrigin(null, "pt-BR"));
});

test("browser fallback skips invalid and declined regions and respects language weights", () => {
  const japan = globeOrigin("ZZ", "en-US;q=0.2, fr-FR;q=0, *, ja-JP;q=0.9");
  assert(japan && japan.lat > 30 && japan.lng > 130);
  assert.equal(globeOrigin(null, "en, de;q=0.6, *;q=0.2"), undefined);
});
