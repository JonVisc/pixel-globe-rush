import { expect, test } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import type { Drawing, DraftState } from "@/lib/drawing";

for (const mode of ["sandbox", "live"] as const) {
  test(`${mode} opens hosted Stripe Checkout and verifies the purchase on return`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("Clipboard unavailable")) }
      });
    });
    const drawing: Drawing = {
      id: "49fc9e71-b73f-4a80-87b9-91c0eb02de9e", state: "checkout", count: 1, amountCents: 100, expiresAt: null
    };
    const draft: DraftState = {
      enabled: true, stripeCheckout: mode, revision: 1, pixels: [[389 * COLUMNS + 1490, "#ff8b38"]], drawing: null
    };
    await page.route("**/api/drawing", (route) => route.fulfill({ json: draft }));
    await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ body: "Stripe test checkout" }));
    let statusChecks = 0;
    await page.route("**/api/drawing/stripe-checkout", async (route) => {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({ revision: 1 });
        draft.drawing = drawing;
        return route.fulfill({ json: { draft, url: "https://checkout.stripe.com/test" } });
      }
      expect(route.request().method()).toBe("PATCH");
      expect(route.request().postDataJSON()).toEqual({ id: drawing.id });
      statusChecks++;
      draft.drawing = { ...drawing, state: statusChecks === 1 ? "securing" : "confirmed" };
      if (statusChecks === 2) draft.pixels = [];
      return route.fulfill({ json: { draft } });
    });

    await page.goto("/");
    await page.getByRole("button", { name: "Paint", exact: true }).click();
    await page.getByRole("button", { name: "Checkout", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("$1.00 USD")).toBeVisible();
    const sandboxNote = dialog.getByText(/Stripe sandbox/);
    if (mode === "sandbox") await expect(sandboxNote).toBeVisible();
    else await expect(sandboxNote).toHaveCount(0);
    await dialog.getByRole("button", { name: "Continue to Stripe" }).click();
    await expect(page).toHaveURL("https://checkout.stripe.com/test");

    await page.goto("/?resume=stripe");
    await expect(dialog.getByRole("heading", { name: "Confirming your purchase…" })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Pixel Purchase Confirmed!" })).toBeVisible();
    await expect(dialog.getByText(/Congratulations on your Pixel Globe Rush purchase/)).toBeVisible();
    const field = dialog.getByRole("textbox", { name: "Shareable Link", exact: true });
    const copy = dialog.getByRole("button", { name: "Copy Shareable Link" });
    await expect(field).toHaveValue(/\/s\//);
    expect((await copy.boundingBox())!.y).toBeGreaterThan((await field.boundingBox())!.y);
    await copy.click();
    await expect(field).toBeFocused();
    await expect(dialog.getByRole("status").filter({ hasText: "Select and copy the link manually." })).toBeVisible();
    expect(statusChecks).toBe(2);
  });
}

test("paused live checkout keeps existing payment checks available", async ({ page }) => {
  const drawing: Drawing = {
    id: "49fc9e71-b73f-4a80-87b9-91c0eb02de9e", state: "checkout", count: 1, amountCents: 100, expiresAt: null
  };
  const draft: DraftState = {
    enabled: true, stripeCheckout: "paused", revision: 1, pixels: [[389 * COLUMNS + 1490, "#ff8b38"]], drawing
  };
  await page.route("**/api/drawing", (route) => route.fulfill({ json: draft }));
  await page.goto("/?resume=stripe_cancel");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("New pixel purchases are temporarily paused.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Continue to Stripe" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Check payment status" })).toBeEnabled();
});
