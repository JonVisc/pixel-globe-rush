import { expect, test } from "@playwright/test";

test("purchase and content policies are accessible as drafts for review", async ({ page }) => {
  await page.goto("/");
  const information = page.getByRole("navigation", { name: "Site information" });
  await information.getByRole("link", { name: "Terms & Conditions", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Terms & Conditions", exact: true })).toBeVisible();
  await expect(page.getByText("Draft for review", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Suspension and permanent forfeiture" })).toBeVisible();
  await expect(page.getByText(/permanently barred from making future pixel purchases/)).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  await page.getByRole("link", { name: "Content Policy", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Content Policy", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notice and appeal" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  await information.getByRole("link", { name: "Why", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Why Pixel Globe Rush?" })).toBeVisible();
  await expect(information.getByRole("link", { name: "Terms & Conditions", exact: true })).toBeVisible();
  await expect(page.getByText(/glad you are along for the adventure/)).toBeVisible();
});
