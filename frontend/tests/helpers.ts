import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export function account(): { email: string; password: string; name: string } {
  const { E2E_EMAIL: email, E2E_PASSWORD: password, E2E_NAME: name } = process.env;
  if (!email || !password || !name) {
    throw new Error("Set E2E_EMAIL, E2E_PASSWORD and E2E_NAME (see README.md)");
  }
  return { email, password, name };
}

// axe runs in the page, so the no-JS project skips it.
// Desktop and 360 px scan the same server HTML.
export async function expectAccessible(page: Page) {
  if (test.info().project.name === "no-js") return;
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations).toEqual([]);
}

/** Where the tests reach the API directly; localhost cookies ignore the port, so the page shares them. */
export const API = process.env.API_ORIGIN ?? "http://localhost:8000";

type Request = import("@playwright/test").APIRequestContext;

/** Sign the page's browser context in as the e2e admin through the API; returns the CSRF token. */
async function signInAsAdmin(request: Request): Promise<string> {
  const { email, password } = account();
  const login = await request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
  return ((await login.json()) as { csrf_token: string }).csrf_token;
}

type Named = { list: string; create: string; name: string };

async function findOrCreate(request: Request, csrf: string, { list, create, name }: Named): Promise<string> {
  const find = async () =>
    ((await (await request.get(`${API}/api/v1${list}`)).json()) as { id: string; name: string }[]).find((x) => x.name === name);
  const found = await find();
  if (found) return found.id;
  await request.post(`${API}/api/v1${create}`, { data: { name }, headers: { "X-CSRF-Token": csrf } }); // a 409 means another worker won
  const made = await find();
  if (!made) throw new Error(`could not create ${name}`);
  return made.id;
}

/**
 * The one organisation and category every e2e test makes datasets in, with the admin as a member.
 * One for all: each call sets the admin's organisations, so a second one would race across workers.
 */
export async function uploadSetup(request: Request): Promise<{ organisation: string; category: string }> {
  const csrf = await signInAsAdmin(request);
  const organisation = await findOrCreate(request, csrf, { list: "/organisations", create: "/admin/organisations", name: "E2E Organisation" });
  const category = await findOrCreate(request, csrf, { list: "/categories", create: "/admin/categories", name: "E2E Category" });
  const me = (await (await request.get(`${API}/api/v1/auth/me`)).json()) as { id: string };
  await request.patch(`${API}/api/v1/admin/users/${me.id}`, {
    data: { organisation_ids: [organisation] },
    headers: { "X-CSRF-Token": csrf },
  });
  return { organisation, category };
}
