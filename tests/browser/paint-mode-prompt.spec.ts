import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import { selectMapCell } from "./map-cell";

async function selectGlobeCellFromMap(page: Page, col: number, row: number) {
  const cell = await selectMapCell(page, col, row);
  await page.getByRole("button", { name: "Globe", exact: true }).click();
  await expect(cell).toHaveText(`${col}:${row}`);
}

test("the globe offers Paint Mode for an unowned paintable cell", async ({ page }) => {
  const globe = page.locator(".globe-wrap canvas");
  const prompt = page.getByRole("dialog", { name: "Switch to Paint Mode?" });
  const details = page.getByRole("complementary", { name: "Location information" });
  const closeDetails = details.getByRole("button", { name: "Close location details" });
  await page.goto("/");
  await selectGlobeCellFromMap(page, 1425, 387);
  await expect(details.getByText(/falls outside the land/)).toBeVisible();
  await expect(prompt).toBeHidden();
  await closeDetails.click();

  await selectGlobeCellFromMap(page, 1483, 387);
  await expect(details.getByText("Owned", { exact: true })).toBeVisible();
  await expect(prompt).toBeHidden();
  await closeDetails.click();

  await selectGlobeCellFromMap(page, 1478, 390);
  await expect(globe).toBeVisible();
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Keep exploring" }).click();
  await expect(prompt).toBeHidden();
  await expect(details.getByText("1478:390", { exact: true })).toBeVisible();
  await closeDetails.click();

  await globe.hover();
  await page.mouse.wheel(0, -300);
  await globe.click();
  await expect(details.getByText("1478:390", { exact: true })).toBeVisible();
  await prompt.getByRole("button", { name: "Switch to Paint Mode", exact: true }).click();
  await expect(prompt).toBeHidden();
  await expect(details).toBeHidden();
  await expect(page.locator(".paint-mode-banner")).toHaveText("Paint mode · Selected pixel 1478:390");
  await expect(page.getByRole("button", { name: "Paint", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Checkout", exact: true })).toBeDisabled();

  await expect(page.locator(".globe-wrap")).toHaveClass(/is-painting/);
  await globe.click();
  await expect.poll(async () => (await (await page.request.get("/api/drawing")).json()).pixels)
    .toEqual([[390 * COLUMNS + 1478, "#ff8b38"]]);
  await page.getByRole("button", { name: "Exit Paint", exact: true }).click();
  await expect(details.getByText("1478:390", { exact: true })).toBeVisible();
  await expect(prompt).toBeHidden();
});
