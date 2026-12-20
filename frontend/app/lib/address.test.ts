import assert from "node:assert/strict";
import { test } from "node:test";
import { ADDRESS_PLACEHOLDER, requestOrigin, shownOrigin } from "./address.ts";

test("a local address becomes the placeholder; a real one is kept", () => {
  for (const local of ["http://localhost:5174", "http://127.0.0.1:3001", "http://[::1]:8000", "http://0.0.0.0"]) {
    assert.equal(shownOrigin(local), ADDRESS_PLACEHOLDER, local);
  }
  assert.equal(shownOrigin("https://datahub.icrisat.org"), "https://datahub.icrisat.org");
});

test("behind the TLS proxy the origin is https; without it, it is what the request says", () => {
  const behind = new Request("http://dst.icrisat.org/ai-tools", { headers: { "X-Forwarded-Proto": "https" } });
  assert.equal(requestOrigin(behind), "https://dst.icrisat.org");
  assert.equal(requestOrigin(new Request("http://localhost:5173/")), "http://localhost:5173");
  const odd = new Request("http://dst.icrisat.org/", { headers: { "X-Forwarded-Proto": "gopher" } });
  assert.equal(requestOrigin(odd), "http://dst.icrisat.org");
});
