import assert from "node:assert/strict";
import test from "node:test";
import { matches, peopleLine } from "./people.ts";

const p = (name: string, email: string, role: string) => ({ name, email, access: { role } });
const asha = p("Asha", "asha@icrisat.org", "admin");
const ben = p("Ben", "ben@x.org", "curator");
const people = [asha, ben, p("Cy", "cy@x.org", "curator"), p("Di", "di@x.org", "contributor")];

test("the people line counts each role and leaves out the empty ones", () => {
  assert.equal(peopleLine(people), "4 people · 1 administrator · 2 curators · 1 contributor");
  assert.equal(peopleLine([asha]), "1 person · 1 administrator");
});

test("the filter finds people by name or email, ignoring case", () => {
  assert.equal(matches(asha, "ICRISAT"), true);
  assert.equal(matches(ben, "ben"), true);
  assert.equal(matches(ben, "asha"), false);
  assert.equal(matches(ben, "  "), true);
});
