import assert from "node:assert/strict";
import { test } from "node:test";
import { highlight } from "./highlight.ts";

const kinds = (code: string, lang: "shell" | "json" | "python") =>
  highlight(code, lang)
    .filter((piece) => piece.kind !== "plain" && piece.kind !== "punct")
    .map((piece) => `${piece.kind}:${piece.text}`);

test("the pieces join back into the code, character for character", () => {
  const code = 'claude mcp add --transport http hub \\\n  --header "Authorization: Bearer $HUB_TOKEN"';
  assert.equal(highlight(code, "shell").map((piece) => piece.text).join(""), code);
});

test("shell: the command, flags, strings and the variable inside a string", () => {
  assert.deepEqual(kinds('curl -H "Authorization: Bearer $HUB_TOKEN" "https://YOUR_HUB_ADDRESS/x"', "shell"), [
    "command:curl",
    "flag:-H",
    'string:"Authorization: Bearer ',
    "placeholder:$HUB_TOKEN",
    'string:"',
    'string:"https://',
    "placeholder:YOUR_HUB_ADDRESS",
    'string:/x"',
  ]);
});

test("json: keys differ from values", () => {
  assert.deepEqual(kinds('{ "type": "http", "n": 2, "ok": true }', "json"), ['key:"type"', 'string:"http"', 'key:"n"', "number:2", 'key:"ok"', "keyword:true"]);
});

test("python: keywords and strings", () => {
  assert.deepEqual(kinds("import os, requests\nprint('a')", "python"), ["keyword:import", "string:'a'"]);
});
