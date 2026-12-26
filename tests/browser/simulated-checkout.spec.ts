import { expect, test } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import { PIXELS_PER_BAND } from "@/lib/pixel-feed";

test.skip(!process.env.TEST_CHECKOUT_DATABASE_URL, "Run against a migrated disposable PostgreSQL database.");

test("a simulated payment can resume after reload without publishing before capture is verified", async ({ page, request: visitor }) => {
  const index = 389 * COLUMNS + 1493;
  const session = await page.request.get("/api/drawing");
  const draft = await session.json();
  expect(draft.simulatedCheckout).toBe(true);
  const save = await page.request.put("/api/drawing", { data: { pixels: [[index, "#ff8b38"]], revision: draft.revision } });
  expect(save.ok()).toBe(true);
  const previews = async () => (await (await visitor.get("/api/drawing/previews")).json()).pixels;
  expect(await previews()).toEqual([[index, "#ffd1af"]]);

  await page.goto("/");
  const paint = page.getByRole("button", { name: "Paint", exact: true });
  const checkout = page.getByRole("button", { name: "Checkout", exact: true });
  await paint.click();
  await checkout.click();
  await page.getByRole("button", { name: "Start simulated checkout" }).click();
  const review = page.getByRole("dialog", { name: "Simulated checkout" });
  await expect(review.getByText("$1.00 USD", { exact: true })).toBeVisible();
  await review.getByLabel("Simulated outcome").selectOption("interrupted_after_capture");
  await review.getByRole("button", { name: "Simulate payment" }).click();
  await expect(review.getByRole("button", { name: "Check simulated payment" })).toBeVisible();
  const published = await page.request.get("/api/pixels");
  expect((await published.json()).pixels).toEqual([]);
  const before = await (await page.request.get("/api/pixels/feed")).json();
  expect(before.bands).toEqual([]);
  expect(before.inventory.purchased).toBe(0);
  expect(await previews()).toEqual([[index, "#ffd1af"]]);

  await page.reload();
  await paint.click();
  await checkout.click();
  await review.getByRole("button", { name: "Check simulated payment" }).click();
  await expect(page.getByRole("dialog", { name: "Pixel Purchase Confirmed!" })).toBeVisible();
  await expect.poll(async () => (await (await page.request.get("/api/pixels")).json()).pixels).toEqual([[index, "#ff8b38"]]);
  expect(await previews()).toEqual([]);
  const { bands, inventory } = await (await page.request.get("/api/pixels/feed")).json();
  expect(inventory.purchased).toBe(1);
  expect(inventory.remaining).toBe(before.inventory.remaining - 1);
  expect(bands).toHaveLength(1);
  expect(bands[0].band).toBe(Math.floor(index / PIXELS_PER_BAND));
  const part = await page.request.get(`/api/pixels/feed?band=${bands[0].band}&v=${bands[0].version}`);
  expect(part.ok()).toBe(true);
  const bytes = await part.body();
  expect(bytes.readUInt32LE(0)).toBe(index);
  expect(bytes.subarray(4).toString("hex")).toBe("ff8b38");
  expect((await (await page.request.get("/api/drawing")).json()).pixels).toEqual([]);
});
