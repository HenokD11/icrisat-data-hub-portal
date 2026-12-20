import assert from "node:assert/strict";
import { test } from "node:test";
import { bibtex, parts, ris } from "./cite.ts";
import type { Dataset } from "./words.ts";

const dataset = {
  id: "0f3c2a1b-aaaa-bbbb-cccc-000000000000",
  version: "1.0",
  citation: "Ada Obi; Ben Rao (2024). Sorghum yields v. 2. Version 1.0. ICRISAT. https://hub.test/datasets/0f3c/versions/1.0",
  metadata: {
    title: "Sorghum yields v. 2",
    issue_date: "2024-05-01",
    authors: [{ name: "Ada Obi" }, { name: "Ben Rao" }],
  },
} as unknown as Dataset;

test("parts read the publisher and address from the end of the citation", () => {
  const p = parts(dataset);
  assert.equal(p.publisher, "ICRISAT");
  assert.equal(p.url, "https://hub.test/datasets/0f3c/versions/1.0");
  assert.equal(p.year, "2024");
});

test("bibtex joins authors with and, and leaves out empty fields", () => {
  const text = bibtex(dataset);
  assert.match(text, /^@misc\{hub_0f3c2a1b,/);
  assert.match(text, /author = \{Ada Obi and Ben Rao\}/);
  assert.match(text, /publisher = \{ICRISAT\}/);
  const undated = bibtex({
    ...dataset,
    metadata: { ...dataset.metadata, issue_date: null },
  });
  assert.doesNotMatch(undated, /year/);
});

test("ris has one AU line per author and ends with ER", () => {
  const lines = ris(dataset).split("\r\n");
  assert.equal(lines[0], "TY  - DATA");
  assert.equal(lines.filter((line) => line.startsWith("AU")).length, 2);
  assert.ok(lines.includes("ER  - "));
});
