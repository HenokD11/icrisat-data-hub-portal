import assert from "node:assert/strict";
import test from "node:test";
import { left } from "./expiry.ts";

const NOW = Date.parse("2026-12-19T12:00:00Z");

test("a token's time left is in words, and the last week stands out", () => {
  assert.deepEqual(left("2027-01-18T12:00:00Z", NOW), { state: "fine", words: "in 30 days" });
  assert.deepEqual(left("2026-12-26T12:00:00Z", NOW), { state: "soon", words: "in 7 days" });
  assert.deepEqual(left("2026-12-20T13:00:00Z", NOW), { state: "soon", words: "tomorrow" });
  assert.deepEqual(left("2026-12-19T18:00:00Z", NOW), { state: "soon", words: "today" });
  assert.deepEqual(left("2027-01-18T11:59:00Z", NOW), { state: "fine", words: "in 30 days" });
  assert.deepEqual(left("2026-12-19T11:00:00Z", NOW), { state: "expired", words: "expired" });
});
