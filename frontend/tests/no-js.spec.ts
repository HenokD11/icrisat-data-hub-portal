import { expect, test } from "@playwright/test";

test("without JavaScript, sign-in explains itself instead of failing", async ({ page, request }, info) => {
  test.skip(info.project.name !== "no-js", "only the no-JS project checks this");
  // Playwright only stops scripts, so the browser still hides <noscript>; check the HTML instead.
  const html = await (await request.get("/sign-in")).text();
  expect(html).toMatch(/<noscript><p class="notice">Signing in(<!-- -->)? needs JavaScript/);
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();
});
