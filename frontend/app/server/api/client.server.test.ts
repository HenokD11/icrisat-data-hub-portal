import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../../lib/errors.ts";
import { apiHeaders, apiRead } from "./client.server.ts";

const PORTAL = "http://portal.test/";
const ACCEPT = { Accept: "application/json" };
const withCookie = (cookie: string) => new Request(PORTAL, { headers: { Cookie: cookie } });

test("only the session cookie reaches the API", () => {
  const headers = apiHeaders(withCookie("theme=dark; __Host-hub_session=abc; _ga=1"));
  assert.deepEqual(headers, { ...ACCEPT, Cookie: "__Host-hub_session=abc" });
});

test("no session cookie means no Cookie header", () => {
  assert.deepEqual(apiHeaders(new Request(PORTAL)), ACCEPT);
  assert.deepEqual(apiHeaders(withCookie("x__Host-hub_session=evil")), ACCEPT);
});

const realFetch = globalThis.fetch;
const answering = (make: () => Promise<Response>) => {
  globalThis.fetch = make;
};
const read = () => apiRead(new Request(PORTAL), "/datasets");

test("an API that can't be reached, or fails inside, reads as a 503", async (t) => {
  t.after(() => (globalThis.fetch = realFetch));
  const cases: (() => Promise<Response>)[] = [
    () => Promise.reject(new TypeError("fetch failed")),
    () => Promise.reject(new DOMException("timed out", "TimeoutError")),
    () => Promise.resolve(new Response("Bad Gateway", { status: 502 })),
    () => Promise.resolve(Response.json({ error: { code: "internal" } }, { status: 500 })),
  ];
  for (const make of cases) {
    answering(make);
    await assert.rejects(read(), (thrown: unknown) => thrown instanceof Response && thrown.status === 503);
  }
});

test("a 4xx stays an ApiError for the page to handle", async (t) => {
  t.after(() => (globalThis.fetch = realFetch));
  answering(() => Promise.resolve(Response.json({ error: { code: "not_found" } }, { status: 404 })));
  await assert.rejects(read(), (thrown: unknown) => thrown instanceof ApiError && thrown.status === 404);
});
