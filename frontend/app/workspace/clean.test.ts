import assert from "node:assert/strict";
import { test } from "node:test";
import type { Metadata } from "../lib/api-types";
import { clean, dateProblem } from "./clean.ts";

const empty: Metadata = { authors: [], countries: [], languages: [], subjects: [] };

test("empty author rows and empty ORCIDs are dropped before saving", () => {
  const out = clean({ ...empty, authors: [{ name: " Ana ", orcid: " " }, { name: "  ", orcid: null }] });
  assert.deepEqual(out.authors, [{ name: "Ana", orcid: null }]);
});

test("a 'yes' to personal data without what people agreed to stays unanswered, so step 4 asks for it", () => {
  assert.equal(clean({ ...empty, personal_data: { answer: "yes", consent_scope: " " } }).personal_data, null);
  const no = { answer: "no" } as const;
  assert.deepEqual(clean({ ...empty, personal_data: no }).personal_data, no);
});

test("coverage that ends before it starts is caught before saving", () => {
  assert.match(dateProblem({ ...empty, start_date: "2024-05-01", end_date: "2024-04-30" }) ?? "", /end date/);
  assert.equal(dateProblem({ ...empty, start_date: "2024-05-01", end_date: "2024-05-01" }), undefined);
  assert.equal(dateProblem({ ...empty, start_date: "2024-05-01" }), undefined);
});
