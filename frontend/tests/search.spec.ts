import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { publishedDataset } from "./datasets";
import { expectAccessible } from "./helpers";

// Each test publishes its own dataset and searches for the unique word in its title ("Plot yields 1a2b3c4d").
const wordOf = (title: string) => title.split(" ").at(-1) ?? "";

test("journey J1: anyone searches, reads a result and opens the dataset; it works without JavaScript", async ({ page }) => {
  const { id, title } = await publishedDataset(page.request);
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Find research data" })).toBeVisible();
  await page.getByLabel("Search datasets").fill(wordOf(title));
  await page.getByRole("button", { name: "Search" }).click();

  await expect(page).toHaveURL(new RegExp(`[?&]q=${wordOf(title)}`));
  await expect(page.getByRole("heading", { level: 2, name: "1 dataset" })).toBeVisible();
  const result = page.getByRole("region", { name: "Results" }).getByRole("listitem").filter({ hasText: title }).first();
  await expect(result.getByRole("list", { name: "Status" })).toContainText("Open");
  await expect(result).toContainText("Found in title");
  // Screen 1 (docs/PORTAL.md): summary, format badges, and the organisation, updated date and file count.
  await expect(result.getByRole("list", { name: "Formats" })).toHaveText("CSV");
  await expect(result.getByRole("definition")).toHaveText(["E2E Organisation", /\d{4}$/, "1"]);
  await expectAccessible(page);
  await result.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(`/datasets/${id}`);
});

test("a filter narrows the results and can be removed", async ({ page }) => {
  const { title } = await publishedDataset(page.request);
  await page.context().clearCookies();
  await page.goto(`/?q=${wordOf(title)}`);
  const filters = page.getByRole("navigation", { name: "Filters" });
  const tray = filters.locator("summary", { hasText: "Choose filters (1 dataset)" }); // phones: a tray with the count
  if (await tray.isVisible()) {
    await tray.click();
    await filters.locator("summary", { hasText: /^Country$/ }).click();
  } // wide screens: the sidebar shows every filter at once
  await filters.getByRole("link", { name: "India" }).click();
  await expect(page).toHaveURL(/country=IN/);
  await expect(filters).toContainText("Country: India");
  await expect(filters.getByRole("link", { name: "Clear all filters" })).toHaveAttribute("href", `/?q=${wordOf(title)}`); // keeps the words
  await expect(page.getByRole("heading", { level: 2, name: "1 dataset" })).toBeVisible();
  await expectAccessible(page);
  await filters.getByRole("link", { name: "Remove the country filter" }).click();
  await expect(page).not.toHaveURL(/country=/);
});

test("a typo still finds the dataset and says which words were searched", async ({ page }) => {
  const { title } = await publishedDataset(page.request);
  await page.context().clearCookies();
  const word = wordOf(title);
  const typo = `${word.slice(0, -1)}${word.endsWith("x") ? "y" : "x"}`;
  await page.goto(`/?q=${typo}`);
  await expect(page.getByText(`No datasets match "${typo}". Showing results for ${word}.`)).toBeVisible();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
});

test("no results says what to try next", async ({ page }) => {
  const words = `zzqq${randomUUID().slice(0, 6)}`;
  await page.goto(`/?q=${words}&format=csv`);
  await expect(page.getByRole("heading", { level: 2, name: `0 datasets for "${words}"` })).toBeVisible();
  await expect(page.getByText("removing a filter")).toBeVisible();
  await expectAccessible(page);
});

test("a withdrawn open dataset is listed with its word for signed-out visitors", async ({ page }) => {
  const { title, send, id } = await publishedDataset(page.request);
  await send("post", `/datasets/${id}/status`, { action: "withdraw", reason: "Weighed wet." });
  await page.context().clearCookies();
  await page.goto(`/?q=${wordOf(title)}`);
  const result = page.getByRole("listitem").filter({ hasText: title }).first();
  await expect(result.getByRole("list", { name: "Status" })).toContainText("Withdrawn");
});

test("a filter the API refuses is left out and named, and never rides along with the next search", async ({ page }) => {
  const response = await page.goto("/?year=1&q=millet");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("alert")).toContainText("This link has a filter that isn't valid: Year.");
  await expect(page.getByRole("searchbox", { name: "Search datasets" })).toHaveValue("millet");
  await expect(page.locator('input[type="hidden"][name="year"]')).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("searchbox", { name: "Search datasets" }).fill("sorghum");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\?q=sorghum$/);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the home page lists every dataset with its filters, ten to a page", async ({ page }) => {
  const { title } = await publishedDataset(page.request);
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 2, name: /^\d+ datasets? available$/ })).toBeVisible(); // the API total
  const results = page.getByRole("region", { name: "Results" });
  await expect(results.getByRole("link", { name: title })).toBeVisible(); // newest first
  expect(await results.getByRole("heading", { level: 3 }).count()).toBeLessThanOrEqual(10);
  await expect(page.getByRole("navigation", { name: "Filters" })).toBeVisible();
  await expectAccessible(page);

  // Other journeys publish datasets too, so the hub usually holds more than one page by now.
  const pages = page.getByRole("navigation", { name: "Pages" });
  if (await pages.count()) {
    const phone = test.info().project.name === "mobile-360"; // a phone shows "Page 2 of 8" in place of the numbers
    const current = (n: number) =>
      phone ? expect(pages.getByText(new RegExp(`^Page ${String(n)} of \\d+$`))).toBeVisible() : expect(pages.getByRole("link", { name: `Page ${String(n)}`, exact: true })).toHaveAttribute("aria-current", "page");
    await current(1);
    await pages.getByRole("link", { name: "Next page" }).click();
    await expect(page).toHaveURL(/[?&]page=2(&|$)/);
    await current(2);
    await expect(page.getByText(/^Showing 11–\d+ of \d+$/)).toBeVisible();
    await expect(pages.getByRole("link", { name: "Previous page" })).toBeVisible();
  }
});
