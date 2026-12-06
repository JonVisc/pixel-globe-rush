import { expect, test } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";

test("buyers can review and start checkout while another draft overlaps", async ({ page, browser }) => {
  const index = 389 * COLUMNS + 1496;
  const draft = await (await page.request.get("/api/drawing")).json();
  const saved = await page.request.put("/api/drawing", {
    data: { pixels: [[index, "#63c9f4"]], revision: draft.revision }
  });
  expect(saved.ok()).toBe(true);

  await page.goto("/");
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === "/api/drawing/overlap"),
    page.getByRole("button", { name: "Paint", exact: true }).click()
  ]);
  const notice = page.getByText("Someone else is drafting in this area.", { exact: true });
  const review = page.getByRole("button", { name: "Checkout", exact: true });
  await expect(review).toBeEnabled();
  await expect(notice).toHaveCount(0);

  const buyer = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const otherDraft = await (await buyer.request.get("/api/drawing")).json();
    const overlap = await buyer.request.put("/api/drawing", {
      data: { pixels: [[index, "#f4ac63"]], revision: otherDraft.revision }
    });
    expect(overlap.ok()).toBe(true);

    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(notice).toBeVisible();
    await review.click();
    const dialog = page.getByRole("dialog", { name: "Review drawing" });
    await expect(dialog.getByText("Someone else is drafting in this area.", { exact: true })).toBeVisible();
    await expect(notice).toHaveCount(1);
    await expect(dialog.getByRole("button", { name: "Start mock checkout" })).toBeEnabled();

    const cleared = await buyer.request.put("/api/drawing", {
      data: { pixels: [], revision: (await overlap.json()).revision }
    });
    expect(cleared.ok()).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(notice).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Start mock checkout" })).toBeEnabled();
  } finally {
    await buyer.close();
  }
});
