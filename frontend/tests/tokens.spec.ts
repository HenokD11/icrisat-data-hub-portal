import { expect, test } from "@playwright/test";
import { contributor } from "./datasets";
import { API, expectAccessible } from "./helpers";

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "tokens are made and revoked from the browser");

test("journey J10: a token is shown once, works, and stops working once revoked", async ({ page, playwright }) => {
  await contributor(page.request); // a fresh account: its token list starts empty
  await page.goto("/account/tokens");
  await expect(page.getByText("You have no tokens yet.")).toBeVisible();
  await page.getByRole("button", { name: "Create token" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveAccessibleDescription(/Give the token a name\./);

  await page.getByLabel("Name", { exact: true }).fill("Laptop script");
  await page.getByRole("button", { name: "Create token" }).click();
  const box = page.getByLabel("Token “Laptop script”");
  await expect(box).toHaveValue(/^hub_pat_/);
  const token = await box.inputValue();
  const row = page.getByRole("listitem").filter({ hasText: "Laptop script" });
  await expect(row).toContainText("Last used never");
  await expectAccessible(page);

  const script = await playwright.request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  expect((await script.get(`${API}/api/v1/auth/me`)).status()).toBe(200);

  await page.goto("/workspace");
  await page.goto("/account/tokens");
  await expect(page.getByText(token)).toHaveCount(0); // never shown again
  await expect(row).toContainText(/Last used [A-Z][a-z]{2} \d/); // a date: the script used it
  await expectAccessible(page);

  page.once("dialog", (dialog) => void dialog.accept()); // revoking asks first
  await page.getByRole("button", { name: "Revoke Laptop script" }).click();
  await expect(page.getByText("You have no tokens yet.")).toBeVisible();
  expect((await script.get(`${API}/api/v1/auth/me`)).status()).toBe(401);
  await script.dispose();
});

test("the tokens page needs an account", async ({ page }) => {
  await page.goto("/account/tokens");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount%2Ftokens/);
});
