import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("the welcome appears once and can be reopened from the header", async ({ page }) => {
  await page.goto("/");
  const welcome = page.getByRole("dialog", { name: "Welcome to Pixel Globe Rush" });
  await expect(welcome).toBeVisible();
  await expect(welcome.getByText(/USD per pixel/)).toBeVisible();
  await welcome.getByRole("button", { name: "Explore the globe" }).click();
  await expect(welcome).toHaveCount(0);
  await page.reload();
  await expect(welcome).toHaveCount(0);
  await page.getByRole("button", { name: "How it works" }).click();
  await expect(welcome).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(welcome).toHaveCount(0);
});
