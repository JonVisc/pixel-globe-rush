import { expect, test } from "@playwright/test";

test("published purchase and content policies are accessible from the site", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".globe-wrap canvas")).toBeVisible({ timeout: 15_000 });
  const information = page.getByRole("navigation", { name: "Site information" });
  await information.getByRole("link", { name: "Terms & Conditions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Terms & Conditions", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Draft for review", { exact: false })).toHaveCount(0);
  await expect(page).toHaveTitle("Terms & Conditions | Pixel Globe Rush");
  await expect(page.getByText(/no ownership, title, or other property rights in any physical land or real estate anywhere on Earth/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Suspension and permanent forfeiture" })).toBeVisible();
  await expect(page.getByText(/permanently barred from making future pixel purchases/)).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);

  await page.getByRole("link", { name: "Content Policy", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Content Policy", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notice and appeal" })).toBeVisible();
  await expect(page).toHaveTitle("Content Policy | Pixel Globe Rush");
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);

  await information.getByRole("link", { name: "Why", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Why Pixel Globe Rush?" })).toBeVisible();
  await expect(information.getByRole("link", { name: "Terms & Conditions", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Content Policy", exact: true })).toBeVisible();
  await expect(page.getByText(/glad you are along for the adventure/)).toBeVisible();
});
