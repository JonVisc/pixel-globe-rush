import { expect, test } from "@playwright/test";
import { COLUMNS } from "@/lib/pixel-grid";
import type { Drawing, DraftState } from "@/lib/drawing";

test("staging opens hosted Stripe Checkout and verifies the purchase on return", async ({ page }) => {
  const drawing: Drawing = {
    id: "49fc9e71-b73f-4a80-87b9-91c0eb02de9e", state: "checkout", count: 1, amountCents: 100, expiresAt: null
  };
  const draft: DraftState = {
    enabled: true, stripeCheckout: true, revision: 1, pixels: [[389 * COLUMNS + 1490, "#ff8b38"]], drawing: null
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
  await dialog.getByRole("button", { name: "Continue to Stripe" }).click();
  await expect(page).toHaveURL("https://checkout.stripe.com/test");

  await page.goto("/?resume=stripe");
  await expect(dialog.getByRole("heading", { name: "Confirming your purchase…" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Drawing confirmed" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Shareable Link" })).toBeVisible();
  expect(statusChecks).toBe(2);
});
