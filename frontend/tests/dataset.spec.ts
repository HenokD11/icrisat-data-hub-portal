import { expect, test } from "@playwright/test";
import { contributor, publishedDataset } from "./datasets";
import { API, expectAccessible } from "./helpers";

test("anyone reads an open dataset and downloads it; the page carries the API's signposts", async ({ page }) => {
  const errors: string[] = []; // a blocked script or style (CSP) shows up as a console error
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  const { id, title } = await publishedDataset(page.request);
  await page.context().clearCookies(); // the rest is signed out
  const api = (await page.request.get(`${API}/api/v1/datasets/${id}`)).headers();

  const response = await page.goto(`/datasets/${id}`);
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  expect(headers.link).toBe(api.link);
  expect(headers.vary).toMatch(/accept/i);
  expect(headers["content-usage"]).toBe(api["content-usage"]);
  await expect(page).toHaveTitle(`${title} · ICRISAT Data Hub`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const badges = page.getByRole("list", { name: "Status" });
  await expect(badges.getByText("Open", { exact: true })).toBeVisible();
  await expect(badges.getByText("Published", { exact: true })).toHaveCount(0); // only a version that isn't published says so
  await expect(page.locator('head link[rel="cite-as"]')).toHaveCount(1);
  const jsonld = await page.locator('script[type="application/ld+json"]').textContent();
  expect(JSON.parse(jsonld ?? "")).toHaveProperty("@context");
  await expect(page.getByRole("link", { name: "Download plots.csv" })).toHaveAttribute("href", `/api/v1/datasets/${id}/files/plots.csv/content?version=1.0`);
  await expect(page.getByRole("link", { name: "maize" })).toHaveAttribute("href", "http://aims.fao.org/aos/agrovoc/c_12332"); // a subject by its name
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test("the Files and Access tabs are links, so they work without JavaScript", async ({ page }) => {
  const { id } = await publishedDataset(page.request);
  await page.context().clearCookies();
  await page.goto(`/datasets/${id}`);
  await page.getByRole("link", { name: "Files", exact: true }).click();
  await expect(page.getByRole("link", { name: "Files", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table", { name: /Files in version/ }).getByRole("link", { name: "plots.csv" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "Access and licence" }).click();
  await expect(page.getByRole("heading", { name: "Access: Open" })).toBeVisible();
  await expect(page.getByRole("link", { name: "CC-BY-4.0", exact: true })).toBeVisible();
  // The side panel's licence is a search filter, named for where it goes.
  await expect(page.getByRole("link", { name: "CC-BY-4.0: find datasets with this licence" })).toHaveAttribute("href", "/?licence=CC-BY-4.0");
  await expectAccessible(page);
});

test("a .md or .json address, or an Accept for Markdown, gets the API's record", async ({ request }) => {
  const { id, title } = await publishedDataset(request);
  const markdown = await request.get(`/datasets/${id}.md`);
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  expect(await markdown.text()).toContain(title);
  const json = await request.get(`/datasets/${id}.json`);
  expect(((await json.json()) as { id: string }).id).toBe(id);
  const asked = await request.get(`/datasets/${id}`, { headers: { Accept: "text/markdown" } });
  expect(asked.headers()["content-type"]).toContain("text/markdown");
  expect(asked.headers().vary).toMatch(/accept/i);
});

test("a withdrawn open dataset is a tombstone for everyone, signed in or out", async ({ page }) => {
  const { id, title, send } = await publishedDataset(page.request);
  await send("post", `/datasets/${id}/status`, { action: "withdraw", reason: "The yields were entered in the wrong unit." });
  await page.goto(`/datasets/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "This dataset was withdrawn" })).toBeVisible();
  await expect(page.locator("p.lead")).toHaveText(title);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(title);
  await expect(page.getByText("The yields were entered in the wrong unit.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Download/ })).toHaveCount(0);
  await expectAccessible(page);

  await page.context().clearCookies();
  await page.goto(`/datasets/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "This dataset was withdrawn" })).toBeVisible();
  await expect(page.getByText("The yields were entered in the wrong unit.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Download/ })).toHaveCount(0);
});

test("signed out, a withdrawn restricted dataset is not found, with a way to sign in", async ({ page }) => {
  const { id, send } = await publishedDataset(page.request, "restricted");
  await send("post", `/datasets/${id}/status`, { action: "withdraw", reason: "Consent was withdrawn." });
  await page.context().clearCookies();
  const response = await page.goto(`/datasets/${id}`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Dataset not found" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "sign in" })).toHaveAttribute("href", `/sign-in?next=${encodeURIComponent(`/datasets/${id}`)}`);
  await expectAccessible(page);
});

test("signed in without access, a reader asks for it", async ({ page }) => {
  test.skip(test.info().project.name === "no-js", "requesting access posts from the browser");
  const { id } = await publishedDataset(page.request, "restricted");
  await page.context().clearCookies();
  await contributor(page.request);
  await page.goto(`/datasets/${id}`);
  await expect(page.getByRole("heading", { name: "Request access to the data" })).toBeVisible();
  await expect(page.getByText("Name the project the data is for.").first()).toBeVisible();
  const form = page.getByText("Fill in a request"); // phones open the form on a tap
  if (await form.isVisible()) await form.click();
  await page.getByRole("button", { name: "Request access" }).click();
  const purpose = page.getByLabel("What will you use the data for?");
  await expect(purpose).toBeFocused(); // the first field with an error
  await expect(purpose).toHaveAccessibleDescription(/Say what you will use the data for\./);
  await expect(page.getByText("Tick both to send your request.", { exact: true })).toBeVisible();
  await purpose.fill("Yield gap analysis for the 2026 sorghum breeding review.");
  await page.getByLabel("Not try to identify any person in the data").check();
  await page.getByLabel("Not pass the data on to anyone else").check();
  await page.getByRole("button", { name: "Request access" }).click();
  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  await expectAccessible(page);
  await page.reload(); // this browser remembers it asked
  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask again" })).toBeVisible();
});

test("an address that is not a dataset id is a 404 and never reaches another API path", async ({ request }) => {
  for (const path of ["/datasets/..%2Fadmin%2Fusers.json", "/datasets/..%2Fadmin%2Fusers.md", "/datasets/..%2Fadmin%2Fusers", "/datasets/not-an-id", "/datasets/not-an-id/versions/1.0", `/datasets/${crypto.randomUUID()}/versions/abc`, `/datasets/${crypto.randomUUID()}/versions/..%2F1.0`]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(response.headers()["content-type"] ?? "", path).not.toContain("application/json");
  }
});

test("the Data tab shows column statistics, the first rows and a Parquet download; the Dictionary its columns", async ({ page }) => {
  const { id } = await publishedDataset(page.request);
  await page.context().clearCookies();
  await page.goto(`/datasets/${id}?tab=data`);
  await expect(page.getByText("2 rows · 3 columns")).toBeVisible();
  const stats = page.getByRole("table", { name: "Column statistics" });
  await expect(stats.getByRole("rowheader", { name: "yield_kg" })).toBeVisible();
  await expect(stats.getByText("From 320 to 410, median 365")).toBeVisible();
  // Exact cell: a random id in the preview can contain "410" too.
  await expect(page.getByRole("table", { name: "First 2 rows" }).getByRole("cell", { name: "410", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download plots as Parquet" })).toHaveAttribute("href", `/api/v1/datasets/${id}/files/plots.csv/tables/0/parquet?version=1.0`);
  await expectAccessible(page);

  await page.getByRole("link", { name: "Dictionary", exact: true }).click();
  const dictionary = page.getByRole("table", { name: "plots" });
  await expect(dictionary.getByRole("columnheader", { name: "Unit" })).toBeVisible();
  await expect(dictionary.getByRole("row", { name: /yield_kg/ })).toContainText("Grain yield");
  await expectAccessible(page);
});

test("without access, the Data tab says who sees column details", async ({ page }) => {
  const { id } = await publishedDataset(page.request, "restricted");
  await page.context().clearCookies();
  await contributor(page.request);
  await page.goto(`/datasets/${id}?tab=data`);
  await expect(page.getByText("Column details are shown only to people with access to the data.")).toBeVisible();
});

test("a new version lists what changed, and each version keeps its own page", async ({ page }) => {
  const { id, send } = await publishedDataset(page.request);
  const draft = (await send("post", `/datasets/${id}/versions`, {})) as { metadata: Record<string, unknown> };
  await send("put", `/datasets/${id}/draft`, { ...draft.metadata, description: `${String(draft.metadata.description)} Corrected plot 2.` });
  await send("post", `/datasets/${id}/status`, { action: "submit" });
  await send("post", `/datasets/${id}/status`, { action: "publish" });
  await page.context().clearCookies();

  await page.goto(`/datasets/${id}?tab=versions`);
  const versions = page.getByRole("list").filter({ has: page.getByRole("link", { name: "Version 1.0" }) });
  await expect(versions.getByRole("listitem").first()).toContainText("Version 1.1 (this page)");
  await expect(versions.getByText("Changed: Description")).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("link", { name: "Version 1.0" }).click();
  await expect(page).toHaveURL(`/datasets/${id}/versions/1.0`);
  await expect(page.getByText("A newer version, 1.1, is available.")).toBeVisible();
  await expect(page.getByText(/Version 1\.0\. E2E Organisation/)).toBeVisible(); // the citation names this version
  await expectAccessible(page);

  // Version 1.0's own files and data, not the newest version's.
  await page.getByRole("link", { name: "Files", exact: true }).click();
  await expect(page.getByRole("table", { name: "Files in version 1.0" }).getByRole("link", { name: "plots.csv" })).toHaveAttribute("href", `/api/v1/datasets/${id}/files/plots.csv/content?version=1.0`);
  await page.getByRole("link", { name: "Data", exact: true }).click();
  await expect(page.getByText("2 rows · 3 columns")).toBeVisible();
  await expectAccessible(page);
});

test("a title that tries to close the JSON-LD script stays inside it, as text", async ({ page, request }) => {
  const hostile = `Yields </script><script>window.hacked=1</script> ${String(Date.now())}`;
  const { id } = await publishedDataset(request, "open", undefined, hostile);
  const response = await page.goto(`/datasets/${id}`);
  const html = (await response?.text()) ?? "";
  const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
  expect(block).not.toContain("<"); // React Router writes < as \u003c, so nothing can close the tag
  expect(JSON.stringify(JSON.parse(block))).toContain("window.hacked=1"); // the title is still all there
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(hostile);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});
