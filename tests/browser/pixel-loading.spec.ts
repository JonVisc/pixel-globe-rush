import { expect, test } from "@playwright/test";

test("the globe shows a loading status until all purchased-pixel bands arrive", async ({ page }) => {
  const releaseBand = Promise.withResolvers<void>();
  await page.route("**/api/pixels/feed", (route) => route.fulfill({ json: {
    bands: [{ band: 0, version: "test" }], inventory: { purchased: 1, remaining: 1_234_567 }
  } }));
  await page.route("**/api/pixels/feed?band=*", async (route) => {
    await releaseBand.promise;
    await route.fulfill({ body: Buffer.from([244, 1, 0, 0, 248, 108, 44]) });
  });

  try {
    const bandRequest = page.waitForRequest((request) => new URL(request.url()).searchParams.get("band") === "0");
    await page.goto("/");
    await bandRequest;
    await expect(page.getByRole("status").filter({ hasText: "Loading purchased pixels…" })).toBeVisible();
    const inventory = page.getByRole("status", { name: "Pixel inventory" });
    await expect(inventory).toBeHidden();
    const search = page.getByRole("searchbox", { name: "City or town" });
    await search.focus();
    await page.keyboard.press("Shift+I");
    await expect(search).toHaveValue("I");
    await expect(inventory).toBeHidden();
    await search.fill("");
    await search.blur();
    await page.keyboard.press("Shift+I");
    await expect(inventory).toHaveText(/1 Purchased\s*1,234,567 Remaining/);
    await page.keyboard.press("Shift+I");
    await expect(inventory).toBeHidden();
    await page.keyboard.press("Shift+I");
    await expect(inventory).toBeVisible();
  } finally {
    releaseBand.resolve();
  }
  await expect(page.getByText("Loading purchased pixels…", { exact: true })).toBeHidden();
  await expect(page.getByText("Purchased pixels are temporarily unavailable.", { exact: true })).toBeHidden();
});

test("an unavailable pixel feed replaces the loading status with an error", async ({ page }) => {
  await page.route("**/api/pixels/feed", (route) => route.fulfill({ status: 503, json: { error: "Unavailable" } }));
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "Purchased pixels are temporarily unavailable." })).toBeVisible();
  await expect(page.getByText("Loading purchased pixels…", { exact: true })).toBeHidden();
});
