import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import { CONTENT_GROUP_COLOR } from "@/lib/pixel-content";
import { purchaseShareCode } from "@/lib/purchase-share";

async function reserve(request: APIRequestContext, indices: number[]) {
  const draft = await (await request.get("/api/drawing")).json();
  const response = await request.post("/api/drawing/hold", {
    data: { pixels: indices.map((index) => [index, "#63c9f4"]), revision: draft.revision }
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { drawing } = await response.json();
  return drawing.id as string;
}

test("a buyer can copy their confirmed purchase link and an anonymous visitor can inspect the pixel", async ({ page, browser, context, baseURL }) => {
  test.setTimeout(60_000);
  const col = 1497;
  const row = 389;
  const index = row * COLUMNS + col;
  const id = await reserve(page.request, [index]);
  const path = `/s/${purchaseShareCode(id)}`;
  const visitor = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  try {
    expect((await visitor.request.get(path)).status()).toBe(404);
    expect((await visitor.request.get("/s/invalid")).status()).toBe(404);

    await page.goto("/");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Paint", exact: true }).click();
    await page.getByRole("button", { name: "Checkout", exact: true }).click();
    await expect(page.getByRole("button", { name: "Copy Shareable Link" })).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm mock payment" }).click();
    const field = page.getByRole("textbox", { name: "Shareable Link", exact: true });
    await expect(field).toHaveValue(new URL(path, baseURL).href);
    await expect(field).toHaveJSProperty("readOnly", true);
    await page.getByRole("button", { name: "Copy Shareable Link" }).click();
    await expect(page.getByText("Link copied", { exact: true })).toBeVisible();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toBe(await field.inputValue());

    async function previewHead(target: string) {
      const response = await visitor.request.get(target, { headers: { "User-Agent": "facebookexternalhit/1.1" } });
      expect(response.ok()).toBe(true);
      return (await response.text()).split("</head>")[0];
    }
    expect(await previewHead("/")).toContain('property="og:description" content="Explore the world one pixel at a time.');
    expect(await previewHead(url)).toContain('property="og:title" content="1 pixel · Senegal | Pixel Globe Rush"');

    const edited = await page.request.put("/api/pixels/content", {
      data: { indices: [index], statement: "Open from the same purchase link", websiteUrl: "https://example.com" }
    });
    expect(edited.ok()).toBe(true);
    const preview = await previewHead(url);
    expect(preview).toContain('property="og:title" content="Open from the same purchase link | Pixel Globe Rush"');
    expect(preview).toContain('property="og:site_name" content="Pixel Globe Rush"');
    expect(preview).toContain('property="og:description" content="1 pixel · 149 km² · Senegal. Open from the same purchase link"');
    expect(preview).toContain(`rel="canonical" href="https://pixel-globe-rush.example${path}"`);
    expect(preview).toContain(`property="og:image" content="https://pixel-globe-rush.example${path}/image"`);
    const image = await visitor.request.get(`${path}/image`);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toContain("image/png");
    expect(image.headers()["cache-control"]).toBe("no-store");
    const png = await image.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    const publicPage = await visitor.newPage();
    expect((await publicPage.goto(url))?.status()).toBe(200);
    const globe = publicPage.locator(".globe-wrap canvas");
    await expect(globe).toBeVisible({ timeout: 20_000 });
    await expect(publicPage.getByText("Shared purchase · 1 pixel", { exact: true })).toBeVisible();
    await globe.click();
    const details = publicPage.getByRole("complementary", { name: "Location information" });
    await expect(details.getByText(`${col}:${row}`, { exact: true })).toBeVisible();
    await details.getByRole("button", { name: "Close location details" }).click();

    await publicPage.getByRole("button", { name: "Equal-area map" }).click();
    const canvas = publicPage.locator(".map-canvas");
    await canvas.press("Enter");
    await expect(details.getByText(`${col}:${row}`, { exact: true })).toBeVisible();
    await expect(details.getByText("Open from the same purchase link")).toBeVisible();
    await expect(details.getByRole("button", { name: "Shareable Link" })).toHaveCount(0);
    await publicPage.getByRole("button", { name: "Globe", exact: true }).click();
    await expect(publicPage.locator(".globe-wrap canvas")).toBeVisible();
    await expect(details.getByText("Shared purchase", { exact: true })).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("a shared purchase outlines its groups across the antimeridian without interior edges", async ({ page }) => {
  const row = 665;
  const indices = [row * COLUMNS, (row + 1) * COLUMNS - 1, (row + 4) * COLUMNS - 1, (row + 8) * COLUMNS - 1];
  const id = await reserve(page.request, indices);
  expect((await page.request.patch("/api/drawing/hold", { data: { id } })).ok()).toBe(true);
  const shaderErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /shader error/i.test(message.text())) shaderErrors.push(message.text());
  });
  await page.addInitScript((outlineColor) => {
    const lineTo = CanvasRenderingContext2D.prototype.lineTo;
    CanvasRenderingContext2D.prototype.lineTo = function(x, y) {
      if (this.canvas.className === "map-canvas" && this.strokeStyle === outlineColor) {
        const previous = Number(this.canvas.dataset.outlineSegments ?? 0);
        this.canvas.dataset.outlineSegments = String(previous + 1);
        if (x > this.canvas.clientWidth * 0.3 && x < this.canvas.clientWidth * 0.7) {
          this.canvas.dataset.highlightCentered = "true";
        }
      }
      lineTo.call(this, x, y);
    };
    const strokeRect = CanvasRenderingContext2D.prototype.strokeRect;
    CanvasRenderingContext2D.prototype.strokeRect = function(x, y, width, height) {
      if (this.canvas.className === "map-canvas" && this.strokeStyle === outlineColor) this.canvas.dataset.outlinedCell = "true";
      strokeRect.call(this, x, y, width, height);
    };
    const clearRect = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function(x, y, width, height) {
      if (this.canvas.className === "map-canvas") {
        delete this.canvas.dataset.outlineSegments;
        delete this.canvas.dataset.outlinedCell;
        delete this.canvas.dataset.highlightCentered;
      }
      clearRect.call(this, x, y, width, height);
    };
  }, CONTENT_GROUP_COLOR);
  expect((await page.goto(`/s/${purchaseShareCode(id)}`))?.status()).toBe(200);
  await expect(page.locator(".globe-wrap canvas")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const map = page.locator(".map-canvas");
  // The adjacent pair contributes six edges across the seam. The two islands contribute four each.
  await expect(map).toHaveAttribute("data-outline-segments", "14");
  await expect(map).not.toHaveAttribute("data-outlined-cell", "true");
  await expect(map).toHaveAttribute("data-highlight-centered", "true");
  await expect(page.getByRole("button", { name: "Zoom out" })).toBeEnabled();
  expect(shaderErrors).toEqual([]);
});
