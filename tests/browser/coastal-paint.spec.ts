import { expect, test } from "@playwright/test";
import type { PixelEntry } from "@/lib/drawing";
import { COLUMNS, ROWS, WORLD_WIDTH_KM, WORLD_HEIGHT_KM } from "@/lib/pixel-grid";

test("a coastal brush stroke keeps eligible cells through undo, redo, and reload", async ({ page }) => {
  const coast = { col: 1478, row: 388 };
  const zoom = 128;
  const paintCount = page.locator(".paint-count");
  const paint = page.getByRole("button", { name: "Paint", exact: true });
  const review = page.getByRole("button", { name: "Checkout", exact: true });
  const dialog = page.getByRole("dialog");

  async function savedPixels(): Promise<PixelEntry[]> {
    const response = await page.request.get("/api/drawing");
    expect(response.ok()).toBe(true);
    const draft = await response.json();
    expect(draft.mock).toBe(true);
    return draft.pixels;
  }

  async function verifyReview() {
    await review.click();
    await expect(dialog.getByText("11 pixels at $1.00 each", { exact: true })).toBeVisible();
    await expect(dialog.getByText("$11.00 USD", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Draft purchase terms" })).toHaveAttribute("href", "/purchase-terms");
    await expect(dialog.getByRole("link", { name: "Draft content policy" })).toHaveAttribute("href", "/content-policy");
    await dialog.getByRole("button", { name: "Keep painting" }).click();
  }

  await page.goto("/");
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const canvas = page.locator(".map-canvas");
  await expect(canvas).toBeVisible();
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("The map canvas has no bounds.");

  const ratio = WORLD_WIDTH_KM / WORLD_HEIGHT_KM;
  const worldWidth = Math.min(bounds.width, bounds.height * ratio);
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  await page.mouse.click(
    center.x + worldWidth * ((coast.col + 0.5) / COLUMNS - 0.5),
    center.y + worldWidth / ratio * ((coast.row + 0.5) / ROWS - 0.5)
  );

  // At world scale a CSS pixel spans several cells. Use the map's keyboard
  // navigation to put the exact coastal cell at the center before zooming.
  const cellId = page.getByRole("complementary", { name: "Location information" }).getByText(/^\d+:\d+$/);
  const [column, row] = (await cellId.innerText()).split(":").map(Number);
  expect(Math.abs(column - coast.col)).toBeLessThan(4);
  expect(Math.abs(row - coast.row)).toBeLessThan(4);
  for (let step = 0; step < Math.abs(column - coast.col); step++) {
    await canvas.press(column < coast.col ? "ArrowRight" : "ArrowLeft");
  }
  for (let step = 0; step < Math.abs(row - coast.row); step++) {
    await canvas.press(row < coast.row ? "ArrowDown" : "ArrowUp");
  }
  await expect(cellId).toHaveText(`${coast.col}:${coast.row}`);
  for (let scale = 1; scale < zoom; scale *= 2) {
    await page.getByRole("button", { name: "Zoom in" }).click();
  }

  await paint.click();
  await expect(canvas).toHaveClass(/is-painting/);
  await page.getByRole("button", { name: "3 × 3", exact: true }).click();
  const cellWidth = zoom * worldWidth / COLUMNS;
  await page.mouse.move(center.x - 2 * cellWidth, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 2 * cellWidth, center.y, { steps: 12 });
  await page.mouse.up();

  // The stroke covers columns 1475–1481 in these three rows. Only these
  // cells on the Senegal coast are eligible, including adjacent water.
  const expected: PixelEntry[] = [
    ...[1479, 1480, 1481].map((col): PixelEntry => [387 * COLUMNS + col, "#ff8b38"]),
    ...[388, 389].flatMap((row) => [1478, 1479, 1480, 1481].map(
      (col): PixelEntry => [row * COLUMNS + col, "#ff8b38"]
    ))
  ];
  await expect(paintCount).toHaveText("11 pixels");
  await expect.poll(savedPixels).toEqual(expected);
  await verifyReview();

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(paintCount).toHaveText("Drag to paint");
  await expect(review).toBeDisabled();
  await expect.poll(savedPixels).toEqual([]);

  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(paintCount).toHaveText("11 pixels");
  await expect.poll(savedPixels).toEqual(expected);
  await verifyReview();

  await page.reload();
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
  await paint.click();
  await expect(paintCount).toHaveText("11 pixels");
  await expect.poll(savedPixels).toEqual(expected);
  await verifyReview();
  await review.click();
  const closeButton = dialog.getByRole("button", { name: "Close drawing review" });
  await expect(dialog.getByRole("heading", { name: "Review drawing" })).toBeVisible();
  await expect(closeButton).toHaveCSS("background-color", "rgb(114, 39, 48)");
  await dialog.getByRole("button", { name: "Start mock checkout" }).click();
  await expect(dialog.getByRole("heading", { name: "Mock checkout ready" })).toBeVisible();
  await expect(closeButton).toHaveCSS("background-color", "rgb(114, 39, 48)");
  await expect(dialog.getByRole("button", { name: "Cancel mock checkout" })).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm mock payment" }).click();
  await expect(dialog.getByRole("heading", { name: "Pixel Purchase Confirmed!" })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(dialog).toHaveCSS("background-color", "rgb(16, 38, 28)");
  await expect(closeButton).toHaveCSS("background-color", "rgb(26, 54, 39)");
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toHaveCSS("background-color", "rgb(26, 54, 39)");
  await expect(dialog.getByRole("button", { name: "Copy Shareable Link" })).toHaveCSS("background-color", "rgb(157, 230, 183)");
  const close = (await closeButton.boundingBox())!;
  const total = (await dialog.locator(".drawing-total").boundingBox())!;
  expect(total.y - (close.y + close.height)).toBeGreaterThanOrEqual(12);
});

test("the real drawing review offers no timed reservation", async ({ page }) => {
  await page.route("**/api/drawing", (route) => route.fulfill({
    json: { enabled: true, pixels: [[388 * COLUMNS + 1478, "#ff8b38"]], revision: 1, drawing: null }
  }));
  await page.goto("/");
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
  await page.getByRole("button", { name: "Paint", exact: true }).click();
  await page.getByRole("button", { name: "Checkout", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("$1.00 USD", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Online checkout is currently unavailable.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /reserve|hold/i })).toHaveCount(0);
  await expect(dialog.getByText(/15 minutes/i)).toHaveCount(0);
});
