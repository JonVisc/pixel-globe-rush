import { expect, test } from "@playwright/test";
import { selectMapCell } from "./map-cell";

test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

test("a phone-sized map supports pinch zoom, touch painting, undo, and drawing review", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Terms & Conditions", exact: true })).toBeVisible();
  const inventory = page.getByRole("status", { name: "Pixel inventory" });
  await expect(inventory).toBeHidden();
  await page.getByRole("button", { name: "Equal-area map" }).tap();
  await expect(page.getByRole("searchbox", { name: "City or town" })).toBeVisible();
  const map = page.locator(".map-canvas");
  const bounds = await map.boundingBox();
  if (!bounds) throw new Error("The map canvas has no bounds.");
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const session = await context.newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart", touchPoints: [{ ...center, x: center.x - 25 }, { ...center, x: center.x + 25 }]
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove", touchPoints: [{ ...center, x: center.x - 90 }, { ...center, x: center.x + 90 }]
  });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByRole("button", { name: "Zoom out" })).toBeEnabled();
  await expect(page.getByRole("complementary", { name: "Location information" })).toHaveCount(0);

  await page.getByRole("button", { name: "World view" }).tap();
  await selectMapCell(page, 1494, 389);
  const search = page.getByRole("search", { name: "City and town search" });
  const details = page.getByRole("complementary", { name: "Location information" });
  const [searchBox, detailsBox] = await Promise.all([search.boundingBox(), details.boundingBox()]);
  expect(searchBox && detailsBox && searchBox.y + searchBox.height < detailsBox.y).toBe(true);
  for (let scale = 1; scale < 128; scale *= 2) await page.getByRole("button", { name: "Zoom in" }).tap();
  await page.getByRole("button", { name: "Paint", exact: true }).tap();
  await expect(map).toHaveClass(/is-painting/);
  await page.keyboard.press("Shift+I");
  await expect(inventory).toBeVisible();
  const [inventoryBox, paintToolsBox] = await Promise.all([inventory.boundingBox(), page.locator(".paint-tools").boundingBox()]);
  expect(inventoryBox && paintToolsBox && paintToolsBox.y + paintToolsBox.height < inventoryBox.y).toBe(true);
  await page.touchscreen.tap(center.x, center.y);
  await expect(page.locator(".paint-count")).toHaveText("1 pixel");

  const review = page.getByRole("button", { name: "Checkout", exact: true });
  const reviewBox = await review.boundingBox();
  expect(reviewBox?.height).toBeGreaterThanOrEqual(44);
  await review.tap();
  const dialog = page.getByRole("dialog", { name: "Review drawing" });
  await expect(dialog.getByText("$1.00 USD", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Keep painting" }).tap();
  const actions = page.locator(".paint-actions");
  await expect(actions.getByRole("button")).toHaveText(["Checkout", "Clear Selection", "Exit Paint"]);
  const clear = actions.getByRole("button", { name: "Clear Selection" });
  await clear.tap();
  await expect(clear).toBeDisabled();
  await expect(review).toBeDisabled();
  await expect.poll(async () => (await (await page.request.get("/api/drawing")).json()).pixels).toEqual([]);
  await page.getByRole("button", { name: "Undo", exact: true }).tap();
  await expect(page.locator(".paint-count")).toHaveText("1 pixel");
  await expect(review).toBeEnabled();
  await clear.tap();
  await expect.poll(async () => (await (await page.request.get("/api/drawing")).json()).pixels).toEqual([]);
  await page.reload();
  await page.getByRole("button", { name: "Paint", exact: true }).tap();
  await expect(review).toBeDisabled();
});
