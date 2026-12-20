import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_BYTES, fileProblem, sizeLabel, suggestTitle } from "./upload-rules.ts";

test("files the API accepts pass, in any script", () => {
  for (const name of ["plot_yield (2024).csv", "ምርት.xlsx", "Notes v2.docx", "old.XLS"]) {
    assert.equal(fileProblem({ name, size: 10 }), null, name);
  }
});

test("each refusal has its own plain sentence", () => {
  assert.match(fileProblem({ name: "photo.png", size: 10 }) ?? "", /Only CSV/);
  assert.match(fileProblem({ name: "a;b.csv", size: 10 }) ?? "", /Rename/);
  assert.match(fileProblem({ name: "a.csv", size: 0 }) ?? "", /empty/);
  assert.match(fileProblem({ name: "a.csv", size: MAX_BYTES + 1 }) ?? "", /200 MB/);
});

test("a title suggested from a file name reads like a title", () => {
  assert.equal(suggestTitle("plot_yield_2024-rainy.csv"), "Plot yield 2024 rainy");
});

test("sizes read the way people say them", () => {
  assert.equal(sizeLabel(950), "950 B");
  assert.equal(sizeLabel(12_300), "12 KB");
  assert.equal(sizeLabel(4_400_000), "4.2 MB");
});
