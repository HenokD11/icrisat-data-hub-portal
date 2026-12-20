import assert from "node:assert/strict";
import { test } from "node:test";
import { summary } from "./summary.ts";

const of = (...statuses: string[]) => statuses.map((status) => ({ status })) as unknown as Parameters<typeof summary>[0];
const line = (statuses: string[]) => summary(of(...statuses)).map((part) => part.text).join(" · ");

test("the summary counts what needs the owner first and leaves out empty groups", () => {
  assert.equal(line(["returned", "submitted", "submitted", "published"]), "1 changes requested · 2 in review · 1 published");
  assert.equal(line(["draft", "draft", "returned", "withdrawn"]), "1 changes requested · 2 drafts · 1 withdrawn");
  assert.equal(line(["draft", "published"]), "1 draft · 1 published");
  assert.equal(line(["published"]), "1 published");
});

test("each part points at its group", () => {
  assert.deepEqual(summary(of("draft", "published")).map((part) => part.group), ["draft", "published"]);
  assert.deepEqual(summary(of("returned", "draft")).map((part) => part.group), ["returned", "draft"]);
});
