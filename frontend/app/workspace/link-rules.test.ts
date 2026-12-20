import assert from "node:assert/strict";
import { test } from "node:test";
import { linkProblems, reasonOf } from "./link-rules.ts";

const good = { name: "Soil moisture (daily)", kind: "api", url: "https://example.org/api", secret_env: "" };

test("a complete link has no problems, with or without a credential name", () => {
  assert.deepEqual(linkProblems(good), {});
  assert.deepEqual(linkProblems({ ...good, url: "s3://bucket/key.zarr", secret_env: "SOIL_API_KEY" }), {});
});

test("each bad field gets its own sentence", () => {
  const problems = linkProblems({ name: "a/b", kind: "ftp", url: "example.org", secret_env: "soil-key" });
  assert.deepEqual(Object.keys(problems).sort(), ["link-kind", "link-name", "link-secret", "link-url"]);
});

test("a password in the address is refused, and never repeated", () => {
  const problems = linkProblems({ ...good, url: "https://me:hunter2@example.org/api" });
  assert.ok(problems["link-url"]?.includes("Take the user name and password out"));
  assert.ok(!problems["link-url"]?.includes("hunter2"));
});

test("the reason a link is not working is the check's own words, or a plain sentence for a raw error", () => {
  assert.equal(reasonOf("broken: HTTP 404"), "HTTP 404");
  assert.equal(reasonOf("broken: too many redirects"), "too many redirects");
  assert.equal(reasonOf("refused: not a public address"), "not a public address");
  assert.equal(reasonOf("broken: URLError(ConnectionRefusedError(111, 'Connection refused'))"), "the hub couldn't connect");
  assert.equal(reasonOf("ok"), undefined);
  assert.equal(reasonOf("not checked: not a web address"), undefined);
});
