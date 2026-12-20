import { expect, test } from "@playwright/test";
import { expectAccessible } from "./helpers";

test("the footer's logo goes home and its links open their pages", async ({ page }) => {
  await page.goto("/ai-tools");
  const footer = page.getByRole("contentinfo");
  await footer.getByRole("link", { name: "ICRISAT Data Hub" }).click();
  await expect(page).toHaveURL("/");
  await footer.getByRole("link", { name: "For AI tools" }).click();
  await expect(page).toHaveURL("/ai-tools");
  await expectAccessible(page);
});

test("the footer fits a 360 px screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const box = await page.getByRole("contentinfo").boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(360);
  await expectAccessible(page);
});
