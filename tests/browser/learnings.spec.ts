import { expect, test } from "@playwright/test";

test("the header opens the Learnings article on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const information = page.getByRole("navigation", { name: "Site information" });
  const learnings = information.getByRole("link", { name: "Learnings", exact: true });
  await expect(learnings).toBeInViewport();
  await learnings.click();

  await expect(page.getByRole("heading", { name: "Building Pixel Globe Rush" })).toBeVisible();
  await expect(learnings).toHaveAttribute("aria-current", "page");
  await page.getByRole("navigation", { name: "In this post" }).getByRole("link", { name: "Caching the globe" }).click();
  await expect(page).toHaveURL(/\/learnings#caching$/);
  await expect(page.getByRole("table", { name: /local benchmark/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByRole("link", { name: "Explore the globe", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});
