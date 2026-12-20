import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { contributor } from "./datasets";
import { API, account, expectAccessible } from "./helpers";

/** Sign the page in as the e2e admin. Never change the admin's own access here: other workers use it. */
async function asAdmin(page: Page): Promise<string> {
  const { email, password } = account();
  const login = await page.request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
  return ((await login.json()) as { csrf_token: string }).csrf_token;
}

const unique = (what: string) => `${what} ${randomUUID().slice(0, 8)}`;

test.describe("with JavaScript", () => {
  test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "admin changes post from the browser");

  test("journey J8: an admin invites someone, who activates from the link shown once", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin");
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "People" })).toHaveAttribute("aria-current", "page");
    await expectAccessible(page);
    const email = `invitee-${randomUUID().slice(0, 8)}@example.org`;
    await page.locator("summary", { hasText: "Invite someone" }).click();
    await page.getByLabel("Their email address").fill(email);
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByRole("region", { name: "Invite someone" }).getByRole("status")).toContainText(`Send this link to ${email} now`);
    const link = await page.getByLabel("Activation link").inputValue();
    expect(link).toMatch(/\/activate#token=hub_inv_/);

    await page.context().clearCookies();
    await page.goto(link);
    await page.getByLabel("Your name").fill("Ines Invitee");
    await page.getByLabel("Password", { exact: true }).fill("invitee-password-for-e2e");
    await page.getByLabel("Confirm password").fill("invitee-password-for-e2e");
    await page.getByRole("button", { name: "Activate account" }).click();
    await expect(page).toHaveURL("/sign-in?activated=1");
  });

  test("a cancelled invitation link no longer works", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin");
    await page.locator("summary", { hasText: "Invite someone" }).click();
    await page.getByLabel("Their email address").fill(`cancel-${randomUUID().slice(0, 8)}@example.org`);
    await page.getByRole("button", { name: "Create invitation" }).click();
    await page.getByRole("region", { name: "Invite someone" }).getByRole("status").getByRole("button", { name: "Cancel this invitation" }).click();
    await expect(page.getByRole("region", { name: "Invite someone" }).getByRole("status")).toHaveText("Invitation cancelled. The link no longer works.");
  });

  test("after the link is gone, the invitation waits in a list, without its link, and can be cancelled", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin");
    const email = `waiting-${randomUUID().slice(0, 8)}@example.org`;
    await page.locator("summary", { hasText: "Invite someone" }).click();
    await page.getByLabel("Their email address").fill(email);
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByLabel("Activation link")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Activation link")).toHaveCount(0);
    const waiting = page.getByRole("region", { name: "Waiting to be accepted" });
    const row = waiting.getByRole("listitem").filter({ hasText: email });
    await expect(row).toContainText("Works until");
    expect(await page.content()).not.toContain("hub_inv_");
    await expectAccessible(page);

    await row.getByRole("button", { name: "Cancel this invitation" }).click();
    await expect(page.getByRole("region", { name: "Invite someone" }).getByRole("status")).toHaveText("Invitation cancelled. The link no longer works.");
    await expect(row).toHaveCount(0);
  });

  test("an admin makes someone a curator of a category", async ({ page, playwright }) => {
    const csrf = await asAdmin(page);
    const category = unique("Pulses");
    await page.request.post(`${API}/api/v1/admin/categories`, { data: { name: category }, headers: { "X-CSRF-Token": csrf } });
    const reader = await playwright.request.newContext();
    await contributor(reader);
    const me = (await (await reader.get(`${API}/api/v1/auth/me`)).json()) as { email: string };
    await reader.dispose();

    await page.goto("/admin");
    const row = page.getByRole("listitem").filter({ hasText: me.email });
    await row.locator("summary", { hasText: /^Change / }).click();
    await row.getByLabel("Curator").check();
    await row.getByLabel(category).check();
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.locator(".badge.role")).toHaveText("Curator");
  });

  test("a lost connection says so, and the form keeps what was typed (PORTAL.md)", async ({ page }) => {
    await asAdmin(page);
    const name = unique("Offline Station");
    await page.goto("/admin/organisations");
    await page.route("**/api/v1/admin/organisations", (route) =>
      route.request().method() === "POST" ? route.abort("internetdisconnected") : route.continue(),
    );
    const add = page.getByRole("region", { name: "Add an organisation" });
    await add.locator("summary").click();
    await add.getByLabel("Name").fill(name);
    await add.getByRole("button", { name: "Add organisation" }).click();
    await expect(add.getByRole("alert")).toContainText("We couldn't reach the hub");
    await expect(add.getByLabel("Name")).toHaveValue(name);
  });

  test("an admin adds an organisation, changes it and deactivates it", async ({ page }) => {
    await asAdmin(page);
    const name = unique("Field Station");
    await page.goto("/admin/organisations");
    const add = page.getByRole("region", { name: "Add an organisation" });
    await add.locator("summary").click();
    await add.getByLabel("Name").fill(name);
    await add.getByLabel("Email domains (optional)").fill(`${randomUUID().slice(0, 8)}.example.org`);
    await add.getByRole("button", { name: "Add organisation" }).click();
    const row = page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    await expect(row).toBeVisible();
    await expectAccessible(page);

    await row.locator("summary", { hasText: `Change ${name}` }).click();
    await row.getByLabel("A CGIAR centre").check();
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.locator(".badge", { hasText: "CGIAR" })).toBeVisible();

    await row.locator("summary", { hasText: `Deactivate ${name}` }).click();
    await expect(row).toContainText("Its members lose their membership now");
    await row.getByRole("button", { name: "Deactivate" }).click();
    await expect(row.locator(".badge", { hasText: "Inactive" })).toBeVisible();
  });

  test("an admin adds a category, renames it and deactivates it", async ({ page }) => {
    await asAdmin(page);
    const name = unique("Millets");
    await page.goto("/admin/categories");
    const add = page.getByRole("region", { name: "Add a category" });
    await add.locator("summary").click();
    await add.getByLabel("Name").fill(name);
    await add.getByRole("button", { name: "Add category" }).click();
    const row = page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    await expect(row).toBeVisible();

    const renamed = `${name} and sorghum`;
    await row.locator("summary", { hasText: `Rename ${name}` }).click();
    await row.getByLabel("Name").fill(renamed);
    await row.getByRole("button", { name: "Save" }).click();
    const again = page.getByRole("listitem").filter({ has: page.getByText(renamed, { exact: true }) });
    await expect(again).toBeVisible();
    await again.locator("summary", { hasText: `Deactivate ${renamed}` }).click();
    await again.getByRole("button", { name: "Deactivate" }).click();
    await expect(again.locator(".badge", { hasText: "Inactive" })).toBeVisible();
  });
});

test("only admins get the admin pages; others get a 404, and signed out goes to sign-in", async ({ page }) => {
  await contributor(page.request);
  for (const path of ["/admin", "/admin/organisations", "/admin/categories"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
  }
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await page.context().clearCookies();
  await page.goto("/admin");
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent("/admin")}`);
});

test("without JavaScript, the admin pages read but say their changes need JavaScript", async ({ page }, info) => {
  test.skip(info.project.name !== "no-js", "only the no-JS project checks this");
  await asAdmin(page);
  const response = await page.goto("/admin");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 2, name: "People" })).toBeVisible();
  await expect(page.getByText(/\d+ people · /)).toBeVisible();
  const html = await (await page.request.get("/admin")).text();
  expect(html).toMatch(/Inviting someone(<!-- -->)? needs JavaScript/); // React may split the text with a comment
});
