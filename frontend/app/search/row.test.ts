import assert from "node:assert/strict";
import { test } from "node:test";
import { apiPage, formats, pageList, showing, summary } from "./row.ts";

test("formats name each file type once, and links as Link", () => {
  assert.deepEqual(formats(["plots.csv", "yield.CSV", "notes.docx"], 0), ["CSV", "DOCX"]);
  assert.deepEqual(formats([], 2), ["Link"]);
  assert.deepEqual(formats(["README"], 1), ["File", "Link"]);
});

test("a summary is the description's opening, cut at a word", () => {
  assert.equal(summary(null), null);
  assert.equal(summary("  Grain   yield per plot. "), "Grain yield per plot.");
  const long = "word ".repeat(60);
  const cut = summary(long) ?? "";
  assert.ok(cut.length <= 201 && cut.endsWith("word…"));
});

test("showing names the range of this page, and nothing when one page holds all", () => {
  assert.equal(showing(1, 12, 20), null);
  assert.equal(showing(1, 112, 20), "Showing 1–20 of 112");
  assert.equal(showing(6, 112, 20), "Showing 101–112 of 112");
});

test("portal pages of 10 come from API pages of 20", () => {
  assert.deepEqual(apiPage(1), { page: 1, skip: 0 });
  assert.deepEqual(apiPage(2), { page: 1, skip: 10 });
  assert.deepEqual(apiPage(3), { page: 2, skip: 0 });
  assert.deepEqual(apiPage(1000), { page: 500, skip: 10 });
});

test("the page list keeps the first, the last and the neighbours, with gaps between", () => {
  assert.deepEqual(pageList(1, 1), [1]);
  assert.deepEqual(pageList(1, 3), [1, 2, 3]);
  assert.deepEqual(pageList(1, 12), [1, 2, 3, null, 12]);
  assert.deepEqual(pageList(6, 12), [1, null, 4, 5, 6, 7, 8, null, 12]);
  assert.deepEqual(pageList(12, 12), [1, null, 10, 11, 12]);
  assert.deepEqual(pageList(4, 12), [1, 2, 3, 4, 5, 6, null, 12]);
});
