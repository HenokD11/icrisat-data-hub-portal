import assert from "node:assert/strict";
import test from "node:test";
import { queueLine, waited } from "./queue.ts";

const NOW = "2026-12-19T12:00:00Z";

test("waiting time is in whole days, never negative", () => {
  assert.equal(waited("2026-12-19T01:00:00Z", NOW), "today");
  assert.equal(waited("2026-12-18T11:00:00Z", NOW), "1 day");
  assert.equal(waited("2026-12-14T12:00:00Z", NOW), "5 days");
  assert.equal(waited("2026-12-20T12:00:00Z", NOW), "today");
});

test("the queue line counts and names the oldest", () => {
  assert.equal(queueLine(["2026-12-14T12:00:00Z", "2026-12-18T12:00:00Z", null], NOW), "3 waiting, oldest first · the oldest has waited 5 days");
  assert.equal(queueLine([null], NOW), "1 waiting, oldest first");
  assert.equal(queueLine(["2026-12-19T09:00:00Z"], NOW), "1 waiting, oldest first");
});
