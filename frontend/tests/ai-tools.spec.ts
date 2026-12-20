/** Screen 11: For AI tools. The page states the MCP server's limits; the last test fails when the server's own words change. */
import { expect, test } from "@playwright/test";
import { LIMITS } from "../app/routes/ai-tools";
import { shownOrigin } from "../app/lib/address";
import { API, account, expectAccessible } from "./helpers";

const n = (value: number) => value.toLocaleString("en");

test("anyone can read how to connect, what the tools do, the limits and what they reach", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "For AI tools" }).click(); // the footer, on every page
  await expect(page).toHaveURL("/ai-tools");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("For AI tools");
  await expect(page.getByText(`${shownOrigin(baseURL ?? "")}/mcp`, { exact: true })).toBeVisible(); // a placeholder on a local address
  await expect(page.getByRole("button", { name: "Copy terminal" })).toBeVisible();
  await expect(page.getByRole("table", { name: "The MCP server's tools" }).getByRole("rowheader")).toHaveText([
    "search_datasets",
    "describe_dataset",
    "preview_table",
    "query_dataset",
  ]);
  await expect(page.getByRole("region", { name: "Limits" })).toContainText(`${n(LIMITS.calls)} calls per 15 minutes`);
  await expect(page.getByRole("link", { name: "API tokens" })).toHaveAttribute("href", "/account/tokens");
  await expectAccessible(page);
});

test("the API tokens page points to it", async ({ page }) => {
  const { email, password } = account();
  await page.request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
  await page.goto("/account/tokens");
  await page.getByRole("main").getByRole("link", { name: "For AI tools" }).click(); // the footer has one too
  await expect(page).toHaveURL("/ai-tools");
});

test("the limits on the page are the ones the MCP server states", async ({ request, baseURL }) => {
  const call = async (method: string, params?: unknown) => {
    const response = await request.post(`${baseURL ?? ""}/mcp`, {
      headers: { Accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method, params },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return ((await response.json()) as { result: Record<string, unknown> }).result;
  };
  const init = await call("initialize", { protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
  expect(init.instructions).toContain(`${n(LIMITS.calls)} calls per 15 minutes`);
  const { tools } = (await call("tools/list")) as { tools: { name: string; description: string }[] };
  const said = Object.fromEntries(tools.map((t) => [t.name, t.description]));
  expect(Object.keys(said).sort()).toEqual(["describe_dataset", "preview_table", "query_dataset", "search_datasets"]);
  expect(said.query_dataset).toContain(`${n(LIMITS.rows)} rows and ${n(LIMITS.chars)} characters`);
  expect(said.query_dataset).toContain(`${n(LIMITS.seconds)} seconds`);
  expect(said.preview_table).toContain(`at most ${n(LIMITS.preview)}`);
  expect(said.describe_dataset).toContain(`up to ${n(LIMITS.columns)} columns`);
});
