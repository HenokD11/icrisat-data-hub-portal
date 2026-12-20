import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectAccessible, uploadSetup } from "./helpers";

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "uploading posts from the browser");

const csv = (name: string, body: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(body) });

async function startDataset(page: Page) {
  await uploadSetup(page.request);
  await page.goto("/workspace/new");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/workspace\/datasets\/[\w-]+\/edit\?step=1$/);
}

test("journey J4: files, describe, access, then submit once nothing is missing", async ({ page }) => {
  await startDataset(page);
  await page.getByLabel("Choose files").setInputFiles([
    csv("plot_yield_2024.csv", "plot,yield_kg\n1,320\n2,410\n"),
    csv("stations.csv", "station,lat\nPatancheru,17.5\n"),
  ]);
  const files = page.getByRole("list", { name: "Files in this draft" });
  await expect(files.getByText(/plot_yield_2024: 2 rows · 2 columns/)).toBeVisible();
  await expect(files.getByText(/stations: 1 rows · 2 columns/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plot yield 2024");
  await expectAccessible(page);

  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).toHaveURL(/step=4/);
  await expect(page.getByRole("link", { name: "Description (at least 50 characters)" })).toBeVisible();

  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByRole("textbox", { name: "Description", exact: true }).fill("Grain yield per plot at two ICRISAT stations, rainy season 2024, weighed at harvest.");
  await page.getByLabel("Author 1: name").fill("A. Tester");
  await page.getByLabel("Issue date").fill("2025-03-14");
  await page.getByLabel("Type").selectOption("Dataset");
  await page.getByLabel("Category").selectOption({ label: "E2E Category" });

  await page.getByRole("link", { name: "Access and personal data", exact: true }).click();
  await page.getByRole("group", { name: /information about people/ }).getByLabel("No").check();
  await page.getByLabel(/^Open: anyone/).check();
  await page.getByLabel("Licence").selectOption("CC-BY-4.0");

  await page.getByRole("link", { name: "Check and submit", exact: true }).click();
  await expect(page.getByText("Everything required is filled in.")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sent for review" })).toBeVisible();
});

test("refused files say why beside the file, and the chooser keeps working", async ({ page }) => {
  await startDataset(page);
  const chooser = page.getByLabel("Choose files");
  const files = page.getByRole("list", { name: "Files in this draft" });
  await chooser.setInputFiles([{ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("x") }]);
  await expect(files.getByText("Only CSV, Excel (.xlsx, .xls) and Word (.docx) files can be uploaded.")).toBeVisible();
  await chooser.setInputFiles([csv("a.csv", "x,y\n1,2\n")]);
  await expect(files.getByText(/a: 1 rows/)).toBeVisible();
  await chooser.setInputFiles([csv("b.csv", "x,y\n1,2\n")]);
  await expect(files.getByText("This file is already in this draft under another name.")).toBeVisible();
});

test("personal data rules out Open, and a saved draft survives a reload", async ({ page }) => {
  await startDataset(page);
  await page.getByRole("link", { name: "Access and personal data", exact: true }).click();
  await page.getByLabel("Yes, or possibly").check();
  await expect(page.getByLabel(/^Open: anyone/)).toBeDisabled();
  await expect(page.getByText("Not available: data that may identify people can't be open.")).toBeVisible();

  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByLabel("Title").fill("Kept after reload");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kept after reload");
});

test("after a reload, the first upload carries the CSRF token and is sent once", async ({ page }) => {
  await startDataset(page);
  await page.reload(); // the page forgets its token
  const puts: (string | undefined)[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("/draft/files/")) puts.push(request.headers()["x-csrf-token"]);
  });
  await page.getByLabel("Choose files").setInputFiles([csv("after_reload.csv", "plot,yield_kg\n1,320\n")]);
  await expect(page.getByRole("list", { name: "Files in this draft" }).getByText(/after_reload: 1 rows/)).toBeVisible();
  expect(puts).toHaveLength(1);
  expect(puts[0]).toBeTruthy();
});

test("the hub's checks show what to look at, and the data dictionary keeps its edits", async ({ page }) => {
  await startDataset(page);
  await page.getByLabel("Choose files").setInputFiles([csv("plots.csv", "plot,yield_kg\n1,320\n1,320\n2,410\n")]);
  const files = page.getByRole("list", { name: "Files in this draft" });
  await expect(files.getByText("Things to check in plots")).toBeVisible();
  await expect(files.getByText("1 row is an exact copy of another row")).toBeVisible();

  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("plots.csv · plots · 2 columns").click();
  const column = page.getByRole("group", { name: /yield_kg/ });
  await column.getByLabel("Title").fill("Grain yield");
  await column.getByLabel("Unit").fill("kg/plot");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("plots.csv · plots · 2 columns").click();
  await expect(page.getByRole("group", { name: /yield_kg/ }).getByLabel("Unit")).toHaveValue("kg/plot");
});

test("countries are picked by name, and coverage can't end before it starts", async ({ page }) => {
  await startDataset(page);
  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("More about the data (optional)").click();
  await page.getByRole("combobox", { name: "Countries" }).fill("Keny");
  await page.getByRole("option", { name: "Kenya" }).click();
  await page.getByRole("combobox", { name: "Countries" }).press("Escape");
  const chosen = page.getByRole("grid", { name: "Chosen countries" });
  await expect(chosen.getByRole("row", { name: "Kenya" })).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel("From", { exact: true }).fill("2024-05-01");
  await page.getByLabel("To", { exact: true }).fill("2024-04-01");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The end date must be on or after the start date." })).toBeVisible(); // a failed save is an alert

  await page.getByLabel("To", { exact: true }).fill("2024-09-30");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("More about the data (optional)").click();
  await expect(page.getByRole("grid", { name: "Chosen countries" }).getByRole("row", { name: "Kenya" })).toBeVisible();
});

const TERMINAG = /\/api\/v1\/vocab\/terminag\?/;
const YIELD = { name: "yield", unit: "kg/ha", low: 0, high: 20000, description: "Grain yield", obo: "AGRO_00000176" };

/** Step 2's data dictionary, with plots.csv's table open. */
async function openPlotsDictionary(page: Page) {
  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("plots.csv · plots · 2 columns").click();
}

/** Focus, then type key by key, as a person does: fill() sends the text in the same moment as the focus, and the list misses it. */
async function typeInto(box: Locator, text: string) {
  await box.click();
  await box.pressSequentially(text);
}

test("a column's standard name comes from a terminag search, or is typed where the hub has none", async ({ page }) => {
  await startDataset(page);
  await page.getByLabel("Choose files").setInputFiles([csv("plots.csv", "plot,yield_kg\n1,320\n2,410\n")]);
  await expect(page.getByRole("list", { name: "Files in this draft" }).getByText(/plots: 2 rows/)).toBeVisible();
  await openPlotsDictionary(page);

  await page.route(TERMINAG, (route) => route.fulfill({ json: [YIELD] })); // CI has no terminag: answered here
  const yieldKg = page.getByRole("group", { name: /yield_kg/ });
  await yieldKg.getByLabel("Unit").fill("kg/plot");
  await typeInto(yieldKg.getByRole("combobox", { name: "Standard name" }), "yie");
  await page.getByRole("option", { name: "yield · kg/ha" }).click();
  await expect(yieldKg.getByRole("combobox", { name: "Standard name" })).toHaveValue("yield");
  await expect(yieldKg.getByLabel("Unit")).toHaveValue("kg/plot"); // the owner's unit stays
  await expect(yieldKg.getByLabel("Description")).toHaveValue("Grain yield");
  await expect(yieldKg.getByLabel("Term address")).toHaveValue("http://purl.obolibrary.org/obo/AGRO_00000176");
  await expectAccessible(page);

  await page.unroute(TERMINAG); // the real API: no terminag here, so a 503
  const plot = page.getByRole("group", { name: /plot ·/ });
  await typeInto(plot.getByRole("combobox", { name: "Standard name" }), "plot_number");
  await expect(page.getByText("The terminag search isn't set up on this hub yet.", { exact: false })).toBeVisible();
  await plot.getByRole("combobox", { name: "Standard name" }).press("Escape");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();

  await page.reload();
  await openPlotsDictionary(page);
  await expect(page.getByRole("group", { name: /yield_kg/ }).getByRole("combobox", { name: "Standard name" })).toHaveValue("yield");
  await expect(page.getByRole("group", { name: /plot ·/ }).getByRole("combobox", { name: "Standard name" })).toHaveValue("plot_number");
});

const AGROVOC = /\/api\/v1\/vocab\/agrovoc\?/; // answered here: CI never asks FAO
const MAIZE = { uri: "http://aims.fao.org/aos/agrovoc/c_12332", label: "maize", also: "corn" };

test("subjects come from an AGROVOC search and are kept; with the search down, the form still saves", async ({ page }) => {
  await page.route(AGROVOC, (route) => route.fulfill({ json: [MAIZE, MAIZE] })); // FAO can repeat a concept
  await startDataset(page);
  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("More about the data (optional)").click();
  const subjects = page.getByRole("combobox", { name: "Subjects" });
  await subjects.fill("corn");
  await page.getByRole("option", { name: "maize (also: corn)" }).click();
  await subjects.press("Escape");
  const chosen = page.getByRole("grid", { name: "Chosen subjects" });
  await expect(chosen.getByRole("row", { name: "maize" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();

  await page.reload(); // the API keeps the name it was picked by
  await page.getByRole("link", { name: "Describe", exact: true }).click();
  await page.getByText("More about the data (optional)").click();
  await expect(page.getByRole("grid", { name: "Chosen subjects" }).getByRole("row", { name: "maize" })).toBeVisible();

  await page.unroute(AGROVOC);
  await page.route(AGROVOC, (route) => route.fulfill({ status: 503, json: { error: { code: "vocabulary_unavailable", details: null } } }));
  await page.getByRole("combobox", { name: "Subjects" }).fill("sorgh");
  await expect(page.getByText("The AGROVOC search isn't available right now.", { exact: false })).toBeVisible();
  await page.getByRole("combobox", { name: "Subjects" }).press("Escape");
  await page.getByLabel("Place").fill("Kano State, Nigeria");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "All changes saved" })).toBeVisible();
});

test("a signed-out visit to the workspace goes to sign-in and comes back", async ({ page }) => {
  await page.goto("/workspace/new");
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent("/workspace/new")}`);
});
