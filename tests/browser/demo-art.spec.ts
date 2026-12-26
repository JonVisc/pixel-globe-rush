import { expect, test } from "@playwright/test";
import { placeArtwork } from "@/lib/simulation/locations";
import { loadServerPaintEligibility } from "@/lib/server-paint-eligibility";
import { selectMapCell } from "./map-cell";

test("demo artists can be hidden across views and never save a draft", async ({ page }) => {
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/api/drawing")) writes++;
  });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Demo artists" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  await expect(page.getByText(/Demo artists are simulated/)).toBeVisible();
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const map = page.locator(".map-canvas");
  await expect(map).toBeVisible();
  const before = await map.screenshot();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
  await expect.poll(async () => before.equals(await map.screenshot())).toBe(false);
  await page.getByRole("button", { name: "Globe", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", { timeout: 15_000 });
  await toggle.click();
  await page.setViewportSize({ width: 375, height: 750 });
  await page.getByRole("button", { name: "Equal-area map" }).click();
  await expect(map).toBeVisible();
  await expect(toggle).toBeInViewport();
  const hint = await page.locator(".globe-hint").boundingBox();
  const credits = await page.locator(".map-credits").boundingBox();
  expect(hint!.y + hint!.height).toBeLessThan(credits!.y);
  expect(writes).toBe(0);
});

test("simulated strokes advance with motion enabled and freeze for reduced motion", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await page.getByRole("button", { name: "Equal-area map" }).click();
  await expect(page.getByText(/Demo artists are simulated/)).toBeVisible({ timeout: 20_000 });
  const map = page.locator(".map-canvas");
  const before = await map.screenshot();
  await expect.poll(async () => before.equals(await map.screenshot())).toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const paused = await map.screenshot();
  await page.clock.fastForward(4000);
  expect(paused.equals(await map.screenshot())).toBe(true);
});

test("a plain text sign is clearly identified as a demo and can be painted over", async ({ page }) => {
  const site = placeArtwork(await loadServerPaintEligibility()).find(({ format }) => format === "sign")!;
  // At a cycle boundary the first billboard is complete.
  await page.clock.setFixedTime(new Date(59 * 20 * 1_500_000 * 1000));
  await page.goto("/");
  await selectMapCell(page, site.left + Math.floor(site.width / 2), site.top + Math.floor(site.height / 2));
  const details = page.getByRole("complementary", { name: "Location information" });
  await expect(details.getByText("Demo ad · TOW", { exact: true })).toBeVisible({ timeout: 15_000 });
  await details.getByRole("button", { name: "Start painting" }).click();
  await expect(page.locator(".map-canvas")).toHaveClass(/is-painting/);
  await expect(page.getByRole("button", { name: "Demo artists" })).toHaveCount(0);
});

test("an abandoned brush test is labeled as an unfinished demo sketch", async ({ page }) => {
  const site = placeArtwork(await loadServerPaintEligibility()).find(({ trial }) => trial === "swatches")!;
  await page.clock.setFixedTime(new Date(59 * 20 * 1_500_000 * 1000));
  await page.goto("/");
  // The first color sample runs horizontally across the top left.
  await selectMapCell(page, site.left + Math.floor(site.width * 0.25), site.top + Math.floor(site.height * 0.17));
  await expect(page.getByText("Demo sketch · Brush test (unfinished)", { exact: true })).toBeVisible();
});
