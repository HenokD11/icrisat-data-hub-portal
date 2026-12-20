/** Screen 10: data held elsewhere. No test reaches the internet: links point at s3:// (not checked) or a
 * loopback address, which the API refuses before connecting. */
import { expect, test, type Page } from "@playwright/test";
import { contributor, publishedDataset } from "./datasets";
import { expectAccessible, uploadSetup } from "./helpers";

async function startDataset(page: Page) {
  await uploadSetup(page.request);
  await page.goto("/workspace/new");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/workspace\/datasets\/[\w-]+\/edit\?step=1$/);
}

/** Most people upload files, so the link form waits behind its summary. */
async function openAddLink(page: Page) {
  await page.locator("summary", { hasText: "Add a link" }).click();
}

async function addLink(page: Page, name: string, kind: string, url: string) {
  await page.getByLabel("Link name").fill(name);
  await page.getByLabel("Kind of data").selectOption({ label: kind });
  await page.getByLabel("Address").fill(url);
  await page.getByRole("button", { name: "Add link" }).click();
}

test.describe("in the upload flow", () => {
  test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "links are added from the browser");

  test("a link takes the place of a file, shows what the check found, and can be removed", async ({ page }) => {
    await startDataset(page);
    await page.getByRole("link", { name: "Check and submit", exact: true }).click();
    await expect(page.getByRole("link", { name: "At least one file or link" })).toBeVisible();
    await page.getByRole("link", { name: "Files or links", exact: true }).click();
    await openAddLink(page);

    await addLink(page, "Soil moisture (daily)", "Zarr store", "s3://soil-bucket/moisture.zarr");
    const links = page.getByRole("list", { name: "Links in this draft" });
    const soil = links.getByRole("listitem").filter({ hasText: "Soil moisture (daily)" });
    await expect(soil).toContainText("Not checked");
    await expect(soil).toContainText("Zarr store");
    await expect(page.getByLabel("Link name")).toHaveValue(""); // the form is ready for the next one

    await addLink(page, "Station API", "Web API", "http://127.0.0.1:9/stations");
    const station = links.getByRole("listitem").filter({ hasText: "Station API" });
    await expect(station).toContainText("Not working: not a public address");
    await expect(station).toContainText("the hub only reaches public addresses");
    await expectAccessible(page);

    await page.getByRole("link", { name: "Check and submit", exact: true }).click();
    await expect(page.getByRole("link", { name: "At least one file or link" })).toHaveCount(0);

    await page.getByRole("link", { name: "Files or links", exact: true }).click();
    await station.getByRole("button", { name: "Remove Station API" }).click();
    await expect(station).toHaveCount(0);
    await expect(soil).toBeVisible();
  });

  test("each wrong field says what to fix, and a password in the address is never repeated", async ({ page }) => {
    await startDataset(page);
    await openAddLink(page);
    await page.getByLabel("Link name").fill("a/b");
    await page.getByLabel("Address").fill("https://me:hunter2@example.org/api");
    await page.getByRole("button", { name: "Add link" }).click();
    const summary = page.getByRole("alert").filter({ hasText: "There is a problem" });
    await expect(summary.getByRole("link")).toHaveText([/Give the link a name/, /Choose what kind/, /Take the user name and password out/]);
    await expect(summary).not.toContainText("hunter2");
    await expect(page.getByLabel("Address")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("list", { name: "Links in this draft" })).toHaveCount(0);
  });
});

test("on the dataset page, the address shows only to readers who may use the data", async ({ page }) => {
  const link = { name: "Soil API", kind: "api", url: "http://127.0.0.1:9/soil", secret_env: "SOIL_API_KEY" };
  const { id } = await publishedDataset(page.request, "restricted", link); // the owner stays signed in
  await page.goto(`/datasets/${id}?tab=files`);
  const table = page.getByRole("table", { name: "Data held elsewhere" });
  await expect(table.getByRole("link", { name: link.url })).toHaveAttribute("href", link.url);
  await expect(table).toContainText("Needs your own key, set as SOIL_API_KEY.");
  await expect(table).toContainText("Web API");
  await expectAccessible(page);

  await page.context().clearCookies();
  await contributor(page.request); // signed in, but without access to restricted data
  await page.reload();
  await expect(table.getByRole("rowheader", { name: "Soil API" })).toBeVisible();
  await expect(table).not.toContainText(link.url);
  await expect(table).not.toContainText("SOIL_API_KEY");
});
