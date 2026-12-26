import { expect, test } from "@playwright/test";

test("the globe rotates until a pointer or wheel interaction and can be resumed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const globe = page.locator(".globe-wrap canvas");
  const pause = page.getByRole("button", { name: "Pause rotation" });
  const resume = page.getByRole("button", { name: "Resume rotation" });
  await expect(pause).toBeVisible();
  const firstFrame = await globe.screenshot();
  await expect.poll(async () => firstFrame.equals(await globe.screenshot())).toBe(false);

  const bounds = (await globe.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await expect(resume).toBeVisible();
  await page.mouse.move(bounds.x + bounds.width / 2 + 30, bounds.y + bounds.height / 2);
  await page.mouse.up();

  await resume.click();
  await expect(pause).toBeVisible();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, 100);
  await expect(resume).toBeVisible();

  await page.getByRole("button", { name: "Equal-area map" }).click();
  await expect(resume).toHaveCount(0);
  await page.getByRole("button", { name: "Globe", exact: true }).click();
  await expect(resume).toBeVisible();
});

test("reduced motion starts paused and still allows rotation on request", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Resume rotation" }).click();
  await expect(page.getByRole("button", { name: "Pause rotation" })).toBeVisible();
  await page.getByRole("button", { name: "Paint", exact: true }).click();
  await expect(page.getByRole("button", { name: /rotation/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Exit Paint" }).click();
  await expect(page.getByRole("button", { name: "Resume rotation" })).toBeVisible();
});

test("leaving the globe releases each renderer's WebGL context", async ({ page }) => {
  await page.goto("/");
  for (let visit = 0; visit < 3; visit++) {
    await expect(page.getByRole("button", { name: "Resume rotation" })).toBeVisible();
    const context = await page.locator(".globe-wrap canvas").evaluateHandle((canvas: HTMLCanvasElement) => canvas.getContext("webgl2"));
    try {
      expect(await context.evaluate((gl) => gl?.isContextLost())).toBe(false);
      await page.getByRole("button", { name: "Equal-area map" }).click();
      await expect.poll(() => context.evaluate((gl) => gl?.isContextLost())).toBe(true);
    } finally {
      await context.dispose();
    }
    if (visit < 2) await page.getByRole("button", { name: "Globe", exact: true }).click();
  }
});

test("Shift+T previews the camera route across views", async ({ page }) => {
  await page.goto("/");
  const globe = page.locator(".globe-wrap canvas");
  await expect(globe).toBeVisible();
  const before = await globe.screenshot();
  await page.keyboard.press("Shift+t");
  await expect.poll(async () => before.equals(await globe.screenshot())).toBe(false);
  await page.getByRole("button", { name: "Equal-area map" }).click();
  const map = page.locator(".map-canvas");
  await expect(map).toBeVisible();
  const preview = await map.screenshot();
  await page.keyboard.press("Shift+t");
  await expect.poll(async () => preview.equals(await map.screenshot())).toBe(false);
});
