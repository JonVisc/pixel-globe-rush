import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { COLUMNS, ROWS, WORLD_HEIGHT_KM, WORLD_WIDTH_KM } from "@/lib/pixel-grid";

async function selectGlobeCellFromMap(page: Page, col: number, row: number) {
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const map = page.locator(".map-canvas");
  await expect(map).toBeVisible();
  const bounds = await map.boundingBox();
  if (!bounds) throw new Error("The map canvas has no bounds.");
  const ratio = WORLD_WIDTH_KM / WORLD_HEIGHT_KM;
  const width = Math.min(bounds.width, bounds.height * ratio);
  await page.mouse.click(
    bounds.x + bounds.width / 2 + width * ((col + 0.5) / COLUMNS - 0.5),
    bounds.y + bounds.height / 2 + width / ratio * ((row + 0.5) / ROWS - 0.5)
  );
  const cell = page.getByRole("complementary", { name: "Location information" }).getByText(/^\d+:\d+$/);
  const [actualCol, actualRow] = (await cell.innerText()).split(":").map(Number);
  expect(Math.abs(actualCol - col)).toBeLessThan(4);
  expect(Math.abs(actualRow - row)).toBeLessThan(4);
  for (let i = 0; i < Math.abs(actualCol - col); i++) await map.press(actualCol < col ? "ArrowRight" : "ArrowLeft");
  for (let i = 0; i < Math.abs(actualRow - row); i++) await map.press(actualRow < row ? "ArrowDown" : "ArrowUp");
  await expect(cell).toHaveText(`${col}:${row}`);
  await page.getByRole("button", { name: "Globe", exact: true }).click();
  await expect(cell).toHaveText(`${col}:${row}`);
}

test("the globe offers Paint Mode for an unowned paintable cell", async ({ page }) => {
  const globe = page.locator(".globe-wrap canvas");
  const prompt = page.getByRole("dialog", { name: "Switch to Paint Mode?" });
  const details = page.getByRole("complementary", { name: "Location information" });
  const closeDetails = details.getByRole("button", { name: "Close location details" });
  await page.goto("/");
  await globe.click();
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
  await expect(page.getByRole("button", { name: "Review drawing" })).toBeDisabled();

  await expect(page.locator(".globe-wrap")).toHaveClass(/is-painting/);
  await globe.click();
  await expect.poll(async () => (await (await page.request.get("/api/drawing")).json()).pixels)
    .toEqual([[390 * COLUMNS + 1478, "#ff8b38"]]);
  await page.getByRole("button", { name: "Exit Paint", exact: true }).click();
  await expect(details.getByText("1478:390", { exact: true })).toBeVisible();
  await expect(prompt).toBeHidden();
});
