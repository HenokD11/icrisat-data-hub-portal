import assert from "node:assert/strict";
import { test } from "node:test";
import { pagePath, safeHref, safeNext } from "./safe.ts";

test("a path on this site is kept, with its query", () => {
  assert.equal(safeNext("/workspace?tab=drafts"), "/workspace?tab=drafts");
});

test("a React Router data address returns to the page, not the raw data", () => {
  assert.equal(safeNext("/workspace/new.data"), "/workspace/new");
  assert.equal(safeNext("/account/tokens.data?x=1"), "/account/tokens?x=1");
  assert.equal(pagePath("/workspace/new.data"), "/workspace/new");
});

test("anything that leaves the site, or nothing, is the home page", () => {
  for (const value of [null, "", "https://evil.org", "//evil.org", "/\\evil.org", "javascript:alert(1)", "evil"]) {
    assert.equal(safeNext(value), "/", String(value));
  }
});

test("only web addresses become links", () => {
  for (const url of ["https://example.org/a?b=c", "http://aims.fao.org/aos/agrovoc/c_12332", "HTTPS://Example.org"]) {
    assert.equal(safeHref(url), url);
  }
  for (const value of [undefined, null, "", "javascript:alert(1)", " javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>x</b>", "/workspace", "//evil.org", "s3://bucket/key", "mailto:a@b.org"]) {
    assert.equal(safeHref(value), undefined, String(value));
  }
});
