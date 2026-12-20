import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));

test("the catalogue uses Public Sans at icrisat.org sizes", () => {
  const css = readFileSync(join(dir, "styles.css"), "utf8");
  const root = readFileSync(join(dir, "root.tsx"), "utf8");
  assert.match(css, /"Public Sans Variable"/);
  assert.doesNotMatch(css, /Source Sans 3|Source Serif 4/);
  assert.match(css, /--step-0:\s*1rem/);
  assert.match(css, /--step-2:\s*1\.875rem/);
  assert.match(css, /--step-3:\s*2\.5rem/);
  assert.match(root, /@fontsource-variable\/public-sans/);
});
