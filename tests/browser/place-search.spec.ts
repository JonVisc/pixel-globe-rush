import { expect, test } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import { SEARCH_AREA_COLOR } from "@/lib/pixel-content";

test("city search frames both views and leaves the paint draft available", async ({ page }) => {
  const draft = await (await page.request.get("/api/drawing")).json();
  const pixels = [[389 * COLUMNS + 1493, "#63c9f4"]];
  const saved = await page.request.put("/api/drawing", { data: { pixels, revision: draft.revision } });
  expect(saved.ok()).toBe(true);
  await page.addInitScript((searchColor) => {
    const stroke: (this: CanvasRenderingContext2D, path?: Path2D) => void = CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke = function(path?: Path2D) {
      if (this.canvas.className.startsWith("map-canvas") && this.strokeStyle === searchColor) {
        this.canvas.dataset.searchHighlighted = "true";
      }
      if (path) stroke.call(this, path);
      else stroke.call(this);
    };
    const fillRect = CanvasRenderingContext2D.prototype.fillRect;
    CanvasRenderingContext2D.prototype.fillRect = function(x, y, width, height) {
      if (this.canvas.className.startsWith("map-canvas") && /^rgba\(255, 227, 151,/.test(String(this.fillStyle))) {
        this.canvas.dataset.selectedPixelFilled = "true";
      }
      fillRect.call(this, x, y, width, height);
    };
    const clearRect = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function(x, y, width, height) {
      delete this.canvas.dataset.searchHighlighted;
      delete this.canvas.dataset.selectedPixelFilled;
      clearRect.call(this, x, y, width, height);
    };
  }, SEARCH_AREA_COLOR);
  await page.goto("/");
  const globe = page.locator(".globe-wrap canvas");
  await expect(globe).toBeVisible({ timeout: 15_000 });
  const search = page.getByRole("search", { name: "City and town search" });
  await expect(page.locator(".topbar").getByRole("search")).toHaveCount(0);
  const field = page.getByRole("searchbox", { name: "City or town" });
  await expect(field).toBeVisible();
  await field.fill("San Diego");
  await page.getByRole("button", { name: "San Diego, California, United States", exact: true }).click();
  const area = page.getByText("Approximate area · San Diego, California, United States", { exact: true });
  await expect(area).toBeVisible();
  await globe.click();
  const details = page.getByRole("complementary", { name: "Location information" });
  await expect(details.getByText("United States of America", { exact: true }).last()).toBeVisible();
  const [searchBox, detailsBox] = await Promise.all([search.boundingBox(), details.boundingBox()]);
  expect(searchBox && detailsBox && searchBox.y + searchBox.height < detailsBox.y).toBe(true);
  await page.getByRole("button", { name: "Close location details" }).click();
  await expect(field).toBeVisible();
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const map = page.locator(".map-canvas");
  await expect(map).toHaveAttribute("data-search-highlighted", "true");
  await expect(page.getByRole("button", { name: "Zoom out" })).toBeEnabled();
  await map.press("Enter");
  for (let i = 0; i < 5; i++) await map.press("ArrowLeft");
  await expect(area).toBeVisible();
  await expect(map).toHaveAttribute("data-selected-pixel-filled", "true");
  await page.getByRole("button", { name: "Paint", exact: true }).click();
  await expect(area).toBeVisible();
  await expect(page.locator(".paint-count")).toHaveText("1 pixel");
  await expect(field).toHaveValue("San Diego");
  await page.getByRole("button", { name: "Clear search highlight" }).click();
  await expect(field).toBeVisible();
  await expect(field).toHaveValue("");
  await expect(map).not.toHaveAttribute("data-search-highlighted", "true");
  expect((await (await page.request.get("/api/drawing")).json()).pixels).toEqual(pixels);
});

test("typing waits for a pause and cancels the previous search when the query changes", async ({ page }) => {
  const queries: string[] = [];
  const releaseFirst = Promise.withResolvers<void>();
  await page.route("**/api/places/search?*", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q") ?? "";
    queries.push(query);
    if (query === "San Diego") await releaseFirst.promise;
    await route.fulfill({ json: { results: [{ id: query, label: query }] } });
  });
  await page.clock.install();
  await page.goto("/");
  const field = page.getByRole("searchbox", { name: "City or town" });
  await expect(field).toBeVisible();
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  try {
    await field.fill("S");
    await page.clock.runFor(400);
    await field.fill("San");
    await page.clock.runFor(100);
    await field.fill("San Diego");
    await page.clock.runFor(250);
    expect(queries).toEqual([]);
    await page.clock.runFor(100);
    await expect.poll(() => queries).toEqual(["San Diego"]);

    const cancelled = page.waitForEvent("requestfailed", (request) => request.url().includes("q=San%20Diego"));
    await field.fill("Schenectady");
    await cancelled;
    await page.clock.runFor(350);
    await expect(page.getByRole("button", { name: "Schenectady", exact: true })).toBeVisible();
    expect(queries).toEqual(["San Diego", "Schenectady"]);
  } finally {
    releaseFirst.resolve();
  }
});
