import assert from "node:assert/strict";
import { test } from "node:test";
import { pieces } from "./snippet.ts";

test("marks become marked pieces; the rest is plain text", () => {
  assert.deepEqual(pieces("grain <mark>yield</mark> per plot"), [
    { text: "grain ", marked: false },
    { text: "yield", marked: true },
    { text: " per plot", marked: false },
  ]);
});

test("escaped HTML from a dataset comes back as text, never as tags", () => {
  const out = pieces("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; <mark>maize</mark>");
  assert.deepEqual(out[0], { text: '<script>alert("x")</script> & ', marked: false }); // React renders it as text
});

test("an escaped ampersand before an entity name is undone once only", () => {
  assert.deepEqual(pieces("AT&amp;lt;T"), [{ text: "AT&lt;T", marked: false }]);
});
