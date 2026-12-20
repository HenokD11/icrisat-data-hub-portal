import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { contributor, publishedDataset } from "./datasets";
import { API, expectAccessible } from "./helpers";

test.skip(({ javaScriptEnabled }) => !javaScriptEnabled, "sharing changes post from the browser");

const part = (page: Page, name: string) => page.getByRole("region", { name });

test("journey J9: the owner approves an access request, which becomes a grant", async ({ page, playwright }) => {
  const made = await publishedDataset(page.request, "restricted");
  const reader = await playwright.request.newContext();
  const ask = await contributor(reader);
  await ask("post", `/datasets/${made.id}/access-requests`, { purpose: "Yield gap study for 2025.", no_reidentification: true, no_passing_on: true });
  const asker = (await (await reader.get(`${API}/api/v1/auth/me`)).json()) as { name: string; email: string };
  const who = `${asker.name} (${asker.email})`;

  await page.goto(`/workspace/datasets/${made.id}/sharing`);
  await expect(part(page, "Access requests")).toContainText(`${who} asked on`);
  await expect(part(page, "Access requests")).toContainText("Yield gap study for 2025.");
  await expectAccessible(page);
  await part(page, "Access requests").getByRole("button", { name: "Approve" }).click();
  await expect(part(page, "Access requests")).toContainText("Approved");
  await expect(part(page, "Given access")).toContainText(`${who}, until`);

  const seen = (await (await reader.get(`${API}/api/v1/datasets/${made.id}`)).json()) as { can_download: boolean };
  expect(seen.can_download).toBe(true);
  await reader.dispose();
});

test("journey J9: the owner gives a whole email domain access, then takes it back", async ({ page }) => {
  const made = await publishedDataset(page.request, "restricted");
  await page.goto(`/workspace/datasets/${made.id}/sharing`);
  const grants = part(page, "Given access");
  await grants.getByLabel("Email address").fill(`nobody-${randomUUID().slice(0, 8)}@example.org`);
  await grants.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByRole("alert")).toContainText("No one on the hub uses this email yet.");

  const domain = `${randomUUID().slice(0, 8)}.example.org`; // only an organisation's own domain can be given access
  await made.send("post", "/admin/organisations", { name: `Partner ${domain}`, domains: [domain] });
  await grants.getByLabel("Everyone with an email in a domain").check();
  await grants.getByLabel("Email domain").fill(domain);
  await grants.getByRole("button", { name: "Give access" }).click();
  await expect(grants).toContainText(`Everyone with an @${domain} email, until`);
  await grants.getByRole("button", { name: `Revoke access for Everyone with an @${domain} email` }).click();
  await expect(grants).toContainText("No one has been given access beyond the access level.");
});

test("journey J9: an embargo shows on the dataset page until the owner lifts it", async ({ page }) => {
  const made = await publishedDataset(page.request);
  await page.goto(`/workspace/datasets/${made.id}/sharing`);
  const embargo = part(page, "Embargo");
  await embargo.getByText("Hold the files back with an embargo").click();
  await embargo.getByRole("button", { name: "Set embargo" }).click();
  await expect(embargo.getByLabel("Why the data is held back")).toHaveAccessibleDescription(/Say why the data is held back\./);
  await embargo.getByLabel("Until").fill("2099-01-01");
  await embargo.getByLabel("Why the data is held back").fill("The paper is under review.");
  await embargo.getByRole("button", { name: "Set embargo" }).click();
  await expect(embargo).toContainText("Embargoed until Jan 1, 2099: The paper is under review.");

  await page.goto(`/datasets/${made.id}`);
  await expect(page.getByRole("list", { name: "Status" })).toContainText("Embargoed until Jan 1, 2099");
  await page.goto(`/workspace/datasets/${made.id}/sharing`);
  await part(page, "Embargo").getByRole("button", { name: "Lift embargo" }).click();
  await expect(part(page, "Embargo")).toContainText("No embargo.");
  await page.goto(`/datasets/${made.id}`);
  await expect(page.getByRole("list", { name: "Status" })).not.toContainText("Embargoed");
});

test("someone who doesn't own or review a dataset gets no sharing page", async ({ page }) => {
  const made = await publishedDataset(page.request);
  await contributor(page.request);
  const response = await page.goto(`/workspace/datasets/${made.id}/sharing`);
  expect(response?.status()).toBe(404);
});
