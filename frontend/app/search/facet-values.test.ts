import assert from "node:assert/strict";
import test from "node:test";
import { commonestFirst, matching } from "./facet-values.ts";

const items = commonestFirst({ CI: 2, IN: 9, ET: 4 }, (v) => ({ CI: "Côte d'Ivoire", IN: "India", ET: "Ethiopia" })[v] ?? v);

test("values come commonest first, with their words", () => {
  assert.deepEqual(items.map((i) => i.word), ["India", "Ethiopia", "Côte d'Ivoire"]);
});

test("a typed search matches anywhere, ignoring case and accents", () => {
  assert.deepEqual(matching(items, "cote").map((i) => i.value), ["CI"]);
  assert.deepEqual(matching(items, "IA").map((i) => i.value), ["IN", "ET"]);
  assert.equal(matching(items, "  ").length, 3);
  assert.equal(matching(items, "kenya").length, 0);
});
