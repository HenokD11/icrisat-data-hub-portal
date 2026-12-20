import assert from "node:assert/strict";
import test from "node:test";
import { said } from "./findings.ts";

test("a column finding names the column and counts in words", () => {
  const out = said({ check: "not_type", column: "yield_kg", count: 1200, examples: ["n/a"] });
  assert.equal(out.text, "yield_kg: 1,200 values don't match the column's type");
  assert.equal(out.column, "yield_kg"); // shown as a code chip, so it can't be read as a word
  assert.deepEqual(out.examples, ["n/a"]);
  assert.equal(out.personal, false);
});

test("a table finding starts with a capital", () => {
  assert.equal(said({ check: "duplicate_rows", count: 3, examples: [] }).text, "3 rows are an exact copy of another row");
  assert.equal(said({ check: "duplicate_rows", count: 1, examples: [] }).text, "1 row is an exact copy of another row");
});

test("personal data is marked and its examples are never shown", () => {
  const out = said({ check: "phone_numbers", column: "farmer", count: 2, examples: ["+25*******12"] });
  assert.equal(out.personal, true);
  assert.deepEqual(out.examples, []);
});
