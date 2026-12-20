import { expect, test, type Page } from "@playwright/test";
import { API, account, expectAccessible } from "./helpers";

// Signing in posts from the browser (docs/PORTAL.md: principle 2 covers search and dataset pages).
test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "signing in needs JavaScript; see no-js.spec.ts");

/** An invitation token from the admin, then signed out again, as the invitee would be. */
async function invite(page: Page, email: string): Promise<string> {
  const admin = account();
  const login = await page.request.post(`${API}/api/v1/auth/login`, {
    data: { email: admin.email, password: admin.password },
  });
  const { csrf_token } = (await login.json()) as { csrf_token: string };
  const invitation = await page.request.post(`${API}/api/v1/admin/invitations`, {
    data: { email },
    headers: { "X-CSRF-Token": csrf_token },
  });
  expect(invitation.status()).toBe(201);
  const { token } = (await invitation.json()) as { token: string };
  await page.context().clearCookies();
  return token;
}

async function activate(page: Page, token: string, name: string, password: string) {
  await page.goto(`/activate#token=${token}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Activate account" }).click();
}

test("journey J3: activate, sign in, sign out; the link works only once", async ({ page }, info) => {
  const email = `j3-${info.project.name}-${String(Date.now())}@example.org`;
  const password = "correct horse battery staple";
  const token = await invite(page, email);

  await activate(page, token, "Jo Tester", password);
  await expect(page).toHaveURL("/sign-in?activated=1");
  await expect(page.getByRole("status")).toHaveText(`Your account for ${email} is ready. Sign in with the password you just chose.`);
  await expect(page.getByLabel("Email address")).toHaveValue(email); // filled in from the activation, not the URL
  await expect(page.getByLabel("Password")).toBeFocused();
  await expectAccessible(page);

  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("img", { name: "Signed in as Jo Tester" })).toBeVisible();

  await page.getByRole("img", { name: "Signed in as Jo Tester" }).click(); // the circle opens the account menu
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Signed in as/ })).toHaveCount(0);

  await activate(page, token, "Jo Tester", password);
  await expect(page.getByRole("alert")).toContainText("expired or was already used");
});

test("sign-in errors are plain sentences on their fields; focus goes to the first one", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign in" }).click();
  const email = page.getByLabel("Email address");
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription("Enter your email address.");
  await expect(page.getByLabel("Password")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toHaveCount(0); // no summary repeating the field errors
  await expectAccessible(page);

  await email.fill(`nobody-${String(Date.now())}@example.org`);
  await page.getByLabel("Password").fill("not the right password");
  await page.getByRole("button", { name: "Sign in" }).click();
  const problem = page.getByRole("alert"); // a problem with no field shows above the form and takes focus
  await expect(problem).toBeFocused();
  await expect(problem).toContainText("That email and password don't match an account.");
  await expect(problem).not.toContainText("not the right password");
});

test("sent from a locked page, sign-in says where it leads; the password can be shown", async ({ page }) => {
  await page.goto(`/sign-in?next=${encodeURIComponent("/workspace")}`);
  await expect(page.getByText("Then you go straight to My datasets.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0); // no Sign in link leading away
  const password = page.getByLabel("Password");
  await password.fill("a long pass phrase");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
});

test("after sign-in, ?next= only goes to a page on this site", async ({ page }) => {
  const { email, password, name } = account();
  await page.goto(`/sign-in?next=${encodeURIComponent("//evil.example")}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("img", { name: `Signed in as ${name}` })).toBeVisible();
});

test("a failed activation keeps the link's token, so fixing the mistake and sending again works", async ({ page }, info) => {
  const email = `retry-${info.project.name}-${String(Date.now())}@example.org`;
  const token = await invite(page, email);
  await page.goto(`/activate#token=${token}`);
  await page.getByLabel("Your name").fill("Ri Tester");
  await page.getByLabel("Password", { exact: true }).fill("too short");
  await page.getByLabel("Confirm password").fill("too short");
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription(/must be 15 to 256 characters/);

  const password = "a much longer pass phrase";
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page).toHaveURL("/sign-in?activated=1");
});

test("an activation link without its token says what to do", async ({ page }) => {
  await page.goto("/activate");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This activation link is incomplete");
});
