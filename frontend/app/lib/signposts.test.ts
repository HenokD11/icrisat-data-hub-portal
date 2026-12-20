import assert from "node:assert/strict";
import { test } from "node:test";
import { prefersMarkdown, signposts } from "./signposts.ts";

test("a Link header becomes its entries, with type and profile only when sent", () => {
  const header =
    '<https://hub.test/datasets/1/versions/1.0>; rel="cite-as", ' +
    '<https://hub.test/api/v1/datasets/1/jsonld>; rel="describedby"; type="application/ld+json"; profile="https://schema.org/"';
  assert.deepEqual(signposts(header), [
    { href: "https://hub.test/datasets/1/versions/1.0", rel: "cite-as" },
    { href: "https://hub.test/api/v1/datasets/1/jsonld", rel: "describedby", type: "application/ld+json", profile: "https://schema.org/" },
  ]);
  assert.deepEqual(signposts(null), []);
});

test("Markdown only when it weighs more than HTML", () => {
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.5"), true);
  assert.equal(prefersMarkdown("text/html,application/xhtml+xml,*/*;q=0.8"), false);
  assert.equal(prefersMarkdown("text/html, text/markdown"), false); // a tie stays HTML
  assert.equal(prefersMarkdown(null), false);
});
