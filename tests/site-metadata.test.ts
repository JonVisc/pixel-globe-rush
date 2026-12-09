import assert from "node:assert/strict";
import { test } from "node:test";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { pageMetadata, previewDeployment, siteOrigin } from "@/lib/site-metadata";

test("canonical URLs use the configured HTTPS origin and preview robots omit the sitemap", (t) => {
  const siteUrl = process.env.SITE_URL;
  const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const vercelEnv = process.env.VERCEL_ENV;
  t.after(() => {
    for (const [key, value] of Object.entries({ SITE_URL: siteUrl, VERCEL_PROJECT_PRODUCTION_URL: vercelDomain, VERCEL_ENV: vercelEnv })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.VERCEL_PROJECT_PRODUCTION_URL = "deployment.example";
  process.env.SITE_URL = "http://invalid.example";
  assert.equal(siteOrigin(), "https://deployment.example");
  process.env.SITE_URL = "https://custom.example/";
  process.env.VERCEL_ENV = "production";
  const page = pageMetadata({ path: "/why", title: "Why", description: "About us" });
  assert.equal(String(page.alternates?.canonical), "https://custom.example/why");
  assert.deepEqual(sitemap().map(({ url }) => url), ["https://custom.example", "https://custom.example/why",
    "https://custom.example/learnings", "https://custom.example/purchase-terms", "https://custom.example/content-policy"]);
  assert.equal(robots().sitemap, "https://custom.example/sitemap.xml");

  process.env.VERCEL_ENV = "preview";
  assert.equal(previewDeployment(), true);
  assert.equal(robots().sitemap, undefined);
  assert.deepEqual(sitemap(), []);
});
