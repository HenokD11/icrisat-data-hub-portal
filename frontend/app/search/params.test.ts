import assert from "node:assert/strict";
import { test } from "node:test";
import { badKeys } from "./params.ts";

test("only search parameters the API named are dropped, nothing else from its details", () => {
  assert.deepEqual(badKeys([{ loc: ["query", "access"], msg: "Input should be 'open'" }]), ["access"]);
  assert.deepEqual(badKeys([{ loc: ["query", "page"] }, { loc: ["query", "page"] }]), ["page"]);
  assert.deepEqual(badKeys([{ loc: ["query", "secret"] }, { loc: ["body", "access"] }, null, "x"]), []);
  assert.deepEqual(badKeys(null), []);
});
