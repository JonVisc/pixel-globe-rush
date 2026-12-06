import { expect, test } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import type { OwnedPixelSelection } from "@/lib/pixel-content";
import { selectMapCell } from "./map-cell";

test("an owner can edit one pixel or a content group across purchases", async ({ page }) => {
  const first = 388 * COLUMNS + 1490;
  const neighbor = first + 1;
  const distant = 134 * COLUMNS + 1658;
  const shaderErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Shader Error|VALIDATE_STATUS/.test(message.text())) shaderErrors.push(message.text());
  });

  async function buyMockPixels(indices: number[]) {
    const draft = await (await page.request.get("/api/drawing")).json();
    const reserve = await page.request.post("/api/drawing/hold", {
      data: { pixels: indices.map((index) => [index, "#63c9f4"]), revision: draft.revision }
    });
    expect(reserve.ok()).toBe(true);
    const { drawing } = await reserve.json();
    expect((await page.request.patch("/api/drawing/hold", { data: { id: drawing.id } })).ok()).toBe(true);
  }

  async function read(index: number): Promise<OwnedPixelSelection> {
    const response = await page.request.get(`/api/pixels/content?index=${index}`);
    expect(response.ok()).toBe(true);
    return (await response.json()).selection;
  }

  await buyMockPixels([first, neighbor]);
  await buyMockPixels([distant]);
  const seeded = await page.request.put("/api/pixels/content", {
    data: { indices: [first, distant], statement: "Across two continents", websiteUrl: "https://example.com/map" }
  });
  expect(seeded.ok()).toBe(true);
  expect((await read(first)).matching).toEqual([distant, first]);
  expect((await read(first)).other).toEqual([neighbor]);

  await page.goto("/");
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
  const cellId = await selectMapCell(page, 1490, 388);
  const content = page.getByRole("region", { name: "Pixel content" });
  await expect(content.getByText("Pixels with matching content")).toBeVisible();
  await expect(content.getByText("Other pixels by this owner")).toBeVisible();
  await expect(content.getByRole("link")).toHaveAttribute("href", "https://example.com/map");
  await page.getByRole("button", { name: "Globe", exact: true }).click();
  await expect(page.locator(".globe-wrap canvas")).toBeVisible();
  await expect(content.getByText("Across two continents")).toBeVisible();
  await expect(cellId).toHaveText("1490:388");
  expect(shaderErrors).toEqual([]);

  await content.getByRole("button", { name: "Edit content" }).click();
  await content.getByRole("button", { name: "Select matching pixels" }).click();
  await content.getByRole("textbox", { name: "Statement" }).fill("Shared update");
  await content.getByRole("button", { name: "Save to 2 pixels" }).click();
  await expect(content.getByText("Shared update", { exact: true })).toBeVisible();
  expect((await read(distant)).content?.statement).toBe("Shared update");
  expect((await read(neighbor)).content).toBeNull();

  await content.getByRole("button", { name: "Edit content" }).click();
  await content.getByRole("textbox", { name: "Statement" }).fill("This pixel only");
  await content.getByRole("button", { name: "Save to 1 pixel" }).click();
  await expect(content.getByText("This pixel only", { exact: true })).toBeVisible();
  expect((await read(distant)).content?.statement).toBe("Shared update");
  expect((await read(first)).matching).toEqual([first]);

  await content.getByRole("button", { name: "Edit content" }).click();
  await content.getByRole("textbox", { name: "Statement" }).clear();
  await content.getByRole("textbox", { name: "Website URL" }).clear();
  await content.getByRole("button", { name: "Clear content on 1 pixel" }).click();
  await expect(content.getByRole("button", { name: "Add content" })).toBeVisible();
  expect((await read(first)).content).toBeNull();
  expect((await read(distant)).content?.statement).toBe("Shared update");
});
