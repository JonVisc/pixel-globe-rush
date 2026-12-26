import { expect, test } from "@playwright/test";
import { coordinateToCell, COLUMNS } from "@/lib/pixel-grid";
import { selectMapCell } from "./map-cell";

test("demo art can be replaced by a real purchase", async ({ page }) => {
  await page.route("**/api/place?*", (route) => route.fulfill({ json: { surface: "land" } }));
  test.setTimeout(60_000);
  await page.goto("/");
  const { col, row } = coordinateToCell(-12, -57);
  await selectMapCell(page, col, row);
  const details = page.getByRole("complementary", { name: "Location information" });
  await expect(details.getByText("Demo art · Canopy toucan")).toBeVisible({ timeout: 15_000 });
  for (let scale = 1; scale < 128; scale *= 2) {
    await page.getByRole("button", { name: "Zoom in" }).click();
  }
  await details.getByRole("button", { name: "Start painting" }).click();
  const map = page.locator(".map-canvas");
  await expect(map).toHaveClass(/is-painting/);
  await map.click();
  await expect(page.locator(".paint-count")).toHaveText("1 pixel");
  await expect.poll(async () => (await (await page.request.get("/api/drawing")).json()).pixels)
    .toEqual([[row * COLUMNS + col, "#ff8b38"]]);
  await page.getByRole("button", { name: "Checkout", exact: true }).click();
  await page.getByRole("button", { name: "Start mock checkout" }).click();
  await page.getByRole("button", { name: "Confirm mock payment" }).click();
  await expect(page.getByRole("heading", { name: "Pixel Purchase Confirmed!" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Demo artists" })).toBeVisible({ timeout: 20_000 });
  await selectMapCell(page, col, row);
  await expect(details.getByText("Owned", { exact: true })).toBeVisible();
  await expect(details.getByText("Demo art · Canopy toucan")).toHaveCount(0);
  for (let scale = 1; scale < 128; scale *= 2) {
    await page.getByRole("button", { name: "Zoom in" }).click();
  }
  await details.getByRole("button", { name: "Close location details" }).click();
  await expect.poll(() => map.evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d")!;
    return [...context.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data];
  })).toEqual([255, 139, 56, 255]);
});
