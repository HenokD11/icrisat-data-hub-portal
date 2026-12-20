import assert from "node:assert/strict";
import { test } from "node:test";
import { byStep, grouped } from "./missing.ts";

test("each step counts what it still needs; an unknown field counts in step 2", () => {
  assert.deepEqual(byStep(["files", "title", "licence", "access_level", "something_new"]), [1, 2, 2]);
  assert.deepEqual(byStep([]), [0, 0, 0]);
});

test("the check page groups what is missing by step, in step order, leaving out complete steps", () => {
  assert.deepEqual(grouped(["licence", "title", "files"]), [[1, ["files"]], [2, ["title"]], [3, ["licence"]]]);
  assert.deepEqual(grouped(["licence"]), [[3, ["licence"]]]);
});
