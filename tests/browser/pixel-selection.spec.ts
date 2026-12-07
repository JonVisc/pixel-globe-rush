import { expect, test } from "@playwright/test";
import { cellFromIndex } from "@/lib/pixel-grid";

test("a globe click tolerates small pointer movement while a drag keeps exploring", async ({ page }) => {
  await page.route("**/api/place?*", (route) => route.fulfill({ json: { surface: "water" } }));
  await page.goto("/");
  const globe = page.locator(".globe-wrap canvas");
  const details = page.getByRole("complementary", { name: "Location information" });
  await globe.hover();
  const bounds = await globe.boundingBox();
  if (!bounds) throw new Error("The globe canvas has no bounds.");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;

  await page.mouse.down();
  await page.mouse.move(x + 25, y);
  await page.mouse.up();
  await expect(details).toBeHidden();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y);
  await page.mouse.up();
  await expect(details.getByRole("heading", { name: "Water" })).toBeVisible();
});

test("the next pixel can be selected while the previous place lookup is pending", async ({ page }) => {
  const firstRequest = Promise.withResolvers<void>();
  const releaseFirst = Promise.withResolvers<void>();
  let calls = 0;
  await page.route("**/api/place?*", async (route) => {
    if (++calls === 1) {
      firstRequest.resolve();
      await releaseFirst.promise;
      await route.fulfill({ json: { surface: "land", locality: "Previous place" } });
      return;
    }
    await route.fulfill({ json: { surface: "land", locality: "Current place" } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const map = page.getByLabel(/Equal-area world map/);
  const details = page.getByRole("complementary", { name: "Location information" });
  const pixelId = details.getByText(/^\d+:\d+$/);

  try {
    await map.press("Enter");
    await firstRequest.promise;
    const [col, row] = (await pixelId.innerText()).split(":").map(Number);
    await expect(details.getByRole("heading", { name: "Selected pixel" })).toBeVisible();

    const previousCancelled = page.waitForEvent("requestfailed", (request) => new URL(request.url()).pathname === "/api/place");
    await map.press("ArrowRight");
    const next = cellFromIndex(col + 1, row);
    await expect(pixelId).toHaveText(next.id);
    await expect(details.getByRole("heading", { name: "Current place" })).toBeVisible();
    await previousCancelled;

    await page.getByRole("button", { name: "Globe", exact: true }).click();
    await expect(pixelId).toHaveText(next.id);
    expect(calls).toBe(2);
  } finally {
    releaseFirst.resolve();
  }
});
