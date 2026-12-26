import { expect, test } from "@playwright/test";
import { pixelIndex } from "@/lib/pixel-grid";
import { selectMapCell } from "./map-cell";

test("a second visitor sees a pale, available draft until the artist clears it", async ({ page, browser, baseURL }) => {
  const artist = await browser.newContext({ baseURL });
  const col = 1510;
  const row = 389;
  const index = pixelIndex({ col, row });
  try {
    const draft = await (await artist.request.get("/api/drawing")).json();
    const saved = await artist.request.put("/api/drawing", {
      data: { revision: draft.revision, pixels: [[index, "#ff0000"]] }
    });
    expect(saved.ok()).toBe(true);
    const preview = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/drawing/previews");
    await page.goto("/");
    expect((await (await preview).json()).pixels).toContainEqual([index, "#ff9999"]);
    await selectMapCell(page, col, row);
    const status = page.getByText("Draft · Available", { exact: true });
    await expect(status).toBeVisible();
    await page.getByRole("button", { name: "Globe", exact: true }).click();
    await expect(status).toBeVisible();
    const cleared = await artist.request.put("/api/drawing", {
      data: { revision: (await saved.json()).revision, pixels: [] }
    });
    expect(cleared.ok()).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(status).toHaveCount(0);
  } finally {
    await artist.close();
  }
});
