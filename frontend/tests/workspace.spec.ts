import { expect, test, type Page } from "@playwright/test";
import { contributor, publishedDataset } from "./datasets";
import { expectAccessible } from "./helpers";

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "new versions and messages post from the browser");

/** One dataset's row in a group of /workspace, found by its unique title. */
function row(page: Page, group: string, title: string) {
  return page.getByRole("region", { name: group }).getByRole("listitem").filter({ hasText: title });
}

test("journey J8: a new version starts from Published, and the public page keeps the release", async ({ page }) => {
  const { id, title } = await publishedDataset(page.request);
  await page.goto("/workspace");
  await expect(row(page, "Published", title)).toContainText("Published"); // a first release shows no version badge
  await expectAccessible(page);

  await row(page, "Published", title).locator("summary", { hasText: `More for ${title}` }).click(); // the row's "⋯" menu
  await row(page, "Published", title).getByRole("button", { name: "Start a new version" }).click();
  await expect(page).toHaveURL(`/workspace/datasets/${id}/edit?step=1`);
  await page.goto("/workspace");
  await expect(row(page, "Drafts", title)).toContainText("Version 1.0 stays public until this one is approved.");

  await page.context().clearCookies();
  await page.goto(`/datasets/${id}`);
  await expect(page.getByText(/Version 1\.0\. E2E Organisation/)).toBeVisible(); // the public page still cites 1.0
});

test("journey J5: a returned dataset shows the curator's reason, takes a reply and goes back for review", async ({ page }) => {
  const { id, title, send } = await publishedDataset(page.request);
  await send("post", `/datasets/${id}/versions`, {});
  await send("post", `/datasets/${id}/status`, { action: "submit" });
  await page.goto("/workspace");
  await expect(row(page, "In review", title)).toContainText("Waiting for a curator since");

  await send("post", `/datasets/${id}/status`, { action: "return", reason: "Add the 2023 season." });
  await page.reload();
  await expect(row(page, "Changes requested", title)).toContainText("Add the 2023 season.");
  await expectAccessible(page);

  await row(page, "Changes requested", title).locator("summary", { hasText: `More for ${title}` }).click(); // the card's "⋯" menu
  await row(page, "Changes requested", title).getByRole("link", { name: "Messages" }).click();
  await expect(page.getByRole("heading", { name: /A curator asked for changes/ })).toBeVisible();
  await page.getByLabel("Message", { exact: true }).fill("Added the 2023 season; please look again.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Added the 2023 season" })).toContainText("You"); // your own, marked as yours
  await expect(page.getByRole("status").filter({ hasText: "Message sent." })).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(""); // ready for the next one
  await expect(page.getByLabel("Message", { exact: true })).toBeFocused();
  await expectAccessible(page);

  await page.goto("/workspace");
  await row(page, "Changes requested", title).getByRole("link", { name: "Edit and send again" }).click();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page).toHaveURL(`/workspace/datasets/${id}/submitted`);
});

test("a new account has an empty list with one thing to do, and no one else's thread", async ({ page }) => {
  const { id } = await publishedDataset(page.request);
  await contributor(page.request);
  await page.goto("/workspace");
  await expect(page.getByText("You haven't started a dataset yet.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Start a dataset" })).toBeVisible();
  const response = await page.goto(`/workspace/datasets/${id}/messages`);
  expect(response?.status()).toBe(404);
});
