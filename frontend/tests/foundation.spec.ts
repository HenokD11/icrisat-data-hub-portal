import { type Page, expect, test } from "@playwright/test";
import { account, expectAccessible } from "./helpers";

test("anyone gets the home page, without an account", async ({ page }) => {
  const errors: string[] = []; // Chrome logs a blocked script or style (CSP) as a console error
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("ICRISAT Data Hub");
  await expect(page.getByRole("banner").getByRole("img", { name: "ICRISAT" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: /Data Hub/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Find research data" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Signed in as/ })).toHaveCount(0);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test("an unknown address is a 404 page with a way home", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Page not found · ICRISAT Data Hub");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("img", { name: "ICRISAT" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Search datasets" })).toHaveAttribute("href", "/");
  await expectAccessible(page);
});

test("the first Tab reaches the skip link", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("a stale session cookie still gets the public page", async ({ page }) => {
  // Sent as a header: browsers refuse to store a Secure cookie for an http test origin.
  await page.setExtraHTTPHeaders({ Cookie: "__Host-hub_session=stale" });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  expect(response?.headers()["cache-control"]).toBe("no-store");
  await expect(page.getByRole("img", { name: /Signed in as/ })).toHaveCount(0);
});

test("after signing in through the API, the header shows the user", async ({ page }) => {
  const { email, password, name } = account();
  // Straight to the API: the production server has no /api/v1 proxy, and localhost cookies ignore the port.
  const api = process.env.API_ORIGIN ?? "http://localhost:8000";
  const response = await page.request.post(`${api}/api/v1/auth/login`, { data: { email, password } });
  expect(response.status()).toBe(200);
  await page.goto("/");
  await expect(page.getByRole("img", { name: `Signed in as ${name}` })).toBeVisible();
  await expectAccessible(page);
});

/** Phones keep the signed-in links in the account menu. */
async function openMenuOnPhone(page: Page) {
  if ((page.viewportSize()?.width ?? 1440) < 640) await page.getByRole("img", { name: /Signed in as/ }).click();
}

test("signed-in pages and their data carry the security headers, and nothing keeps them", async ({ page, javaScriptEnabled }) => {
  const { email, password } = account();
  const api = process.env.API_ORIGIN ?? "http://localhost:8000";
  expect((await page.request.post(`${api}/api/v1/auth/login`, { data: { email, password } })).status()).toBe(200);
  const expectSecure = (headers: Record<string, string>) => {
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
    expect(headers["cache-control"]).toBe("no-store");
  };
  const html = (await page.goto("/"))?.headers() ?? {};
  expectSecure(html);
  expect(html["content-security-policy"]).toContain("script-src 'self' 'nonce-"); // e2e runs the production build
  expect(html["strict-transport-security"]).toBe("max-age=63072000");
  if (!javaScriptEnabled) return;
  const data = page.waitForResponse((response) => response.url().includes(".data"));
  await openMenuOnPhone(page);
  await page.getByRole("link", { name: "My datasets" }).click(); // a client navigation fetches the loader data
  expectSecure((await data).headers());
});

test("robots.txt points to the API's sitemap", async ({ request, baseURL }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  const origin = new URL(baseURL ?? "").origin;
  expect(await response.text()).toContain(`Sitemap: ${origin}/api/v1/sitemap.xml`);
});

test("llms.txt and the API catalogue are forwarded to the API", async ({ request }) => {
  const llms = await request.get("/llms.txt");
  expect(llms.status()).toBe(200);
  expect(llms.headers()["content-type"]).toContain("text/markdown");
  const catalog = await request.get("/.well-known/api-catalog");
  expect(catalog.status()).toBe(200);
  expect(catalog.headers()["content-type"]).toContain("application/linkset+json");
  expect(await catalog.json()).toHaveProperty("linkset");
});
