import assert from "node:assert/strict";
import { test } from "node:test";
import { continueTo } from "./continue-to.ts";

test("the sign-in page names where it leads", () => {
  assert.equal(continueTo("/workspace"), "Then you go straight to My datasets.");
  assert.equal(continueTo("/workspace/datasets/abc/edit?step=2"), "Then you go straight to your dataset.");
  assert.equal(continueTo("/review/abc"), "Then you go straight to reviews.");
  assert.equal(continueTo("/somewhere-else"), "Then you go back to the page you were on.");
});

test("no ?next=, home, or another site says nothing", () => {
  assert.equal(continueTo(null), undefined);
  assert.equal(continueTo("/"), undefined);
  assert.equal(continueTo("//evil.example"), undefined);
});
