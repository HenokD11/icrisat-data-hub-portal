import { expect, test, type Page } from "@playwright/test";
import { contributor, publishedDataset } from "./datasets";
import { API, expectAccessible, uploadSetup } from "./helpers";

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "review decisions post from the browser");

type Made = Awaited<ReturnType<typeof publishedDataset>>;

/** A new version of a published dataset, sent for review; `change` edits its metadata first. */
async function submitted(page: Page, made: Made, change: Record<string, unknown> = {}) {
  await made.send("post", `/datasets/${made.id}/versions`, {});
  if (Object.keys(change).length) {
    const draft = (await (await page.request.get(`${API}/api/v1/datasets/${made.id}`)).json()) as { metadata: Record<string, unknown> };
    await made.send("put", `/datasets/${made.id}/draft`, { ...draft.metadata, ...change });
  }
  await made.send("post", `/datasets/${made.id}/status`, { action: "submit" });
}

async function openFromQueue(page: Page, title: string) {
  await page.goto("/review");
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

test("journey J6: a curator finds a submission in the queue, reads it and publishes it", async ({ page }) => {
  const made = await publishedDataset(page.request);
  await submitted(page, made);
  await page.goto("/review");
  await expect(page.getByRole("listitem").filter({ hasText: made.title })).toContainText("waiting since");
  await openFromQueue(page, made.title);
  await expect(page.getByText("The owner says it has no personal data.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Things to check" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page).toHaveURL(`/datasets/${made.id}`);
  await page.goto("/review");
  await expect(page.getByRole("link", { name: made.title })).toHaveCount(0);
});

test("journey J6: publishing wider access than the last release shows the change and asks again", async ({ page }) => {
  const made = await publishedDataset(page.request, "restricted");
  await submitted(page, made, { access_level: "open", access_conditions: null });
  await openFromQueue(page, made.title);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Access changes from Restricted to Open. Publish anyway?")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Publish with wider access" }).click();
  await expect(page).toHaveURL(`/datasets/${made.id}`);
});

test("journey J7: a curator returns a submission with a reason, which the owner then sees", async ({ page }) => {
  const made = await publishedDataset(page.request);
  await submitted(page, made);
  await openFromQueue(page, made.title);
  await page.locator("summary", { hasText: "Return for changes" }).click();
  await page.getByRole("button", { name: "Return to owner" }).click();
  await expect(page.getByLabel("What needs to change")).toHaveAccessibleDescription(/Write what the owner needs to change\./);
  await page.getByLabel("What needs to change").fill("Add the 2023 season.");
  await page.getByRole("button", { name: "Return to owner" }).click();
  await expect(page).toHaveURL("/review");
  await page.goto("/workspace");
  await expect(page.getByRole("region", { name: "Changes requested" }).getByRole("listitem").filter({ hasText: made.title })).toContainText("Add the 2023 season.");
});

test("someone who reviews nothing has no Review link, an empty queue and no review page", async ({ page }) => {
  const made = await publishedDataset(page.request);
  await submitted(page, made);
  await contributor(page.request);
  await page.goto("/review");
  await expect(page.getByText("Nothing is waiting for review.")).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Review" })).toHaveCount(0);
  await page.goto(`/datasets/${made.id}`);
  await expect(page.getByRole("link", { name: "Review this dataset" })).toHaveCount(0);
  const response = await page.goto(`/review/${made.id}`);
  expect(response?.status()).toBe(404);
});

test("a reviewer withdraws a published dataset with a reason, which its page then shows", async ({ page }) => {
  const made = await publishedDataset(page.request);
  await page.goto(`/datasets/${made.id}`);
  await page.getByRole("link", { name: "Review this dataset" }).click();
  await page.locator("summary", { hasText: "Withdraw this dataset" }).click();
  await page.getByRole("button", { name: "Withdraw dataset" }).click();
  await expect(page.getByLabel("Why it is withdrawn")).toBeFocused(); // the first field with an error
  await expect(page.getByLabel("Why it is withdrawn")).toHaveAccessibleDescription(/Write why the dataset is withdrawn\./);
  await expect(page.getByText("Confirm that the files will go.", { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("Why it is withdrawn").fill("The yields were weighed wet.");
  await page.getByLabel("I understand the files will no longer be available.").check();
  await page.getByRole("button", { name: "Withdraw dataset" }).click();
  await expect(page).toHaveURL(`/datasets/${made.id}`);
  await expect(page.getByRole("heading", { name: "This dataset was withdrawn" })).toBeVisible();
  await expect(page.getByText("The yields were weighed wet.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Download/ })).toHaveCount(0);
  await expectAccessible(page);
});

test("an owner who doesn't review their dataset is sent to its messages, not its review page", async ({ page }) => {
  const { organisation } = await uploadSetup(page.request);
  const send = await contributor(page.request, organisation);
  const { id } = (await send("post", "/datasets", { organisation_id: organisation })) as { id: string };
  await page.goto(`/review/${id}`);
  await expect(page).toHaveURL(`/workspace/datasets/${id}/messages`);
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
});
