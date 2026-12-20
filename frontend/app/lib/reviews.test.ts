import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewsAny, reviewsCategory, reviewsOf } from "./reviews.ts";

test("admins review every category, curators only theirs, others none", () => {
  assert.equal(reviewsOf({ role: "admin" }), "all");
  assert.deepEqual(reviewsOf({ role: "curator", category_ids: ["c1"] }), ["c1"]);
  assert.deepEqual(reviewsOf({ role: "contributor" }), []);
  assert.equal(reviewsCategory("all", null), true);
  assert.equal(reviewsCategory(["c1"], "c1"), true);
  assert.equal(reviewsCategory(["c1"], "c2"), false);
  assert.equal(reviewsCategory(["c1"], null), false);
  assert.equal(reviewsAny([]), false);
});
