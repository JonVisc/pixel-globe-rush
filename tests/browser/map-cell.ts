import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { COLUMNS, ROWS, WORLD_HEIGHT_KM, WORLD_WIDTH_KM } from "@/lib/pixel-grid";

export async function selectMapCell(page: Page, col: number, row: number) {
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
  return cell;
}
