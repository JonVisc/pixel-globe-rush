import { expect, test } from "@playwright/test";

test("the home globe centers on the request country and links to the project story", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "X-Vercel-IP-Country": "BR", "Accept-Language": "ja-JP" });
  await page.goto("/");
  const brand = page.getByRole("link", { name: "Pixel Globe Rush home" });
  await expect(brand.locator('img[src="/icon.svg"]')).toBeVisible();
  await expect(page.locator('link[rel="icon"][href^="/favicon.ico"]')).toHaveCount(1);
  expect((await page.request.get("/icon.svg")).ok()).toBe(true);
  expect((await page.request.get("/favicon.ico")).ok()).toBe(true);
  await page.locator(".globe-wrap canvas").click();
  const details = page.getByRole("complementary", { name: "Location information" });
  await expect(details.getByText("Brazil", { exact: true }).last()).toBeVisible();

  await page.getByRole("link", { name: "Why", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Why Pixel Globe Rush?" })).toBeVisible();
  await expect(brand.locator('img[src="/icon.svg"]')).toBeVisible();
  await expect(page.getByRole("link", { name: "1millionpixel.com" })).toHaveAttribute("href", "https://1millionpixel.com/");
  await page.getByRole("link", { name: "Explore the globe" }).click();
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
});
