import { expect, test } from "@playwright/test";

test("public pages expose canonical metadata, a sitemap, and share images", async ({ request }) => {
  const origin = "https://pixel-globe-rush.example";
  const headers = { "User-Agent": "facebookexternalhit/1.1" };
  const home = await request.get("/?utm_source=example&resume=review", { headers });
  expect(home.ok()).toBe(true);
  const head = (await home.text()).split("</head>")[0];
  expect(head).toContain(`rel="canonical" href="${origin}"`);
  expect(head).toContain(`property="og:image" content="${origin}/social-image"`);
  expect(head).toContain('name="twitter:card" content="summary_large_image"');

  const why = await request.get("/why", { headers });
  expect(why.ok()).toBe(true);
  expect(await why.text()).toContain(`rel="canonical" href="${origin}/why"`);

  const robots = await request.get("/robots.txt");
  expect(await robots.text()).toContain(`Sitemap: ${origin}/sitemap.xml`);
  const sitemap = await request.get("/sitemap.xml");
  const urls = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  expect(urls).toEqual([origin, `${origin}/why`, `${origin}/learnings`, `${origin}/purchase-terms`, `${origin}/content-policy`]);

  for (const path of ["/learnings", "/purchase-terms", "/content-policy"]) {
    const document = await request.get(path, { headers });
    expect(document.ok()).toBe(true);
    expect(await document.text()).toContain(`rel="canonical" href="${origin}${path}"`);
  }

  const image = await request.get("/social-image");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toContain("image/png");
  const png = await image.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect((await request.get("/s/invalid/image")).status()).toBe(404);
});
