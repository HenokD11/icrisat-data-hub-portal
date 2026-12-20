import assert from "node:assert/strict";
import { test } from "node:test";
import { isUuid, isVersion } from "./ids.ts";

test("only a UUID is a dataset id", () => {
  assert.equal(isUuid("a9b96c47-580c-4ab3-b4ba-0a9d0a4db001"), true);
  assert.equal(isUuid("../admin/users"), false);
  assert.equal(isUuid("a9b96c47-580c-4ab3-b4ba-0a9d0a4db001/../../admin"), false);
  assert.equal(isUuid(""), false);
});

test("only a number like 1.0 is a version", () => {
  assert.equal(isVersion("1.0"), true);
  assert.equal(isVersion("12.3"), true);
  for (const bad of ["1", "1.0.0", "../1.0", "1.0/../x", "abc", ""]) assert.equal(isVersion(bad), false, bad);
});
