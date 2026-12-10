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

test("returning from sign-in can resolve an existing checkout before combining the guest draft", async ({ page }) => {
  const storageKey = "pixel-globe-rush:paint-draft:v1";
  const pixel = 389 * COLUMNS + 1490;
  const guest: DraftState["pixels"] = [[pixel, "#63c9f4"]];
  await page.addInitScript(({ key, pixels }) => localStorage.setItem(key, JSON.stringify(pixels)), { key: storageKey, pixels: guest });
  const draft: DraftState = {
    enabled: true, stripeCheckout: "live", account: { publicId: "account-fixture" }, draftLinkPending: true,
    pixels: [[pixel + 1, "#ff8b38"], [pixel + 2, "#ff8b38"]], revision: 1,
    drawing: { id: "49fc9e71-b73f-4a80-87b9-91c0eb02de9e", state: "checkout", count: 2, amountCents: 200, expiresAt: null }
  };
  await page.route("**/api/drawing", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { enabled: true, linkRequired: true } });
    if (draft.drawing?.state === "released") {
      return route.fulfill({ json: { ...draft, draftLinkPending: undefined, revision: 2, pixels: [...guest, ...draft.pixels] } });
    }
    return route.fulfill({ json: draft });
  });
  await page.route("**/api/drawing/stripe-checkout", (route) => {
    expect(route.request().method()).toBe("DELETE");
    expect(route.request().postDataJSON()).toEqual({ id: draft.drawing?.id });
    draft.drawing = { ...draft.drawing!, state: "released" };
    return route.fulfill({ json: { draft: { ...draft, draftLinkPending: undefined } } });
  });
  await page.goto("/?resume=review");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Stripe checkout" })).toBeVisible();
  await expect(dialog.getByText(/Your browser draft is saved/)).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(JSON.stringify(guest));

  await dialog.getByRole("button", { name: "Cancel checkout" }).click();
  await expect(dialog.getByRole("button", { name: "Continue to Stripe" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Combine drafts" }).click();
  await expect(dialog.getByText("$3.00 USD")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Continue to Stripe" })).toBeEnabled();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBeNull();
});
