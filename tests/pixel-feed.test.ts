import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePixelBand } from "@/lib/pixel-feed-cache";
import { loadPixelFeed, PIXELS_PER_BAND } from "@/lib/pixel-feed";

test("the pixel feed downloads only changed bands and removes bands absent from the manifest", async (t) => {
  const a = encodePixelBand([[1, "#123456"]]);
  const b = encodePixelBand([[PIXELS_PER_BAND, "#abcdef"]]);
  const changed = encodePixelBand([[PIXELS_PER_BAND + 1, "#012345"]]);
  const responses = [a, b];
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url, "http://localhost");
    if (!path.search) return Response.json({ bands: responses.map(({ version }, band) => ({ band, version })), overview: "AQID/w==" });
    requests.push(path.search);
    const entry = responses[Number(path.searchParams.get("band"))];
    return new Response(Uint8Array.from(Buffer.from(entry.encoded, "base64")));
  });

  const first = await loadPixelFeed([], undefined, (overview) => {
    assert.deepEqual([...overview], [1, 2, 3, 255]);
    assert.equal(requests.length, 0);
  });
  assert.equal(first.unchanged, false);
  assert.deepEqual([...first.pixels], [[1, "#123456"], [PIXELS_PER_BAND, "#abcdef"]]);
  assert.equal(requests.length, 2);
  assert.equal((await loadPixelFeed(first.bands)).unchanged, true);
  assert.equal(requests.length, 2);

  responses[1] = changed;
  const next = await loadPixelFeed(first.bands);
  assert.equal(next.unchanged, false);
  assert.deepEqual([...next.pixels], [[1, "#123456"], [PIXELS_PER_BAND + 1, "#012345"]]);
  assert.equal(requests.length, 3);

  responses.pop();
  const removed = await loadPixelFeed(next.bands);
  assert.equal(removed.unchanged, false);
  assert.deepEqual([...removed.pixels], [[1, "#123456"]]);
  assert.equal(requests.length, 3);
});
