/** Quality findings in plain words; personal-data findings are marked so the page can ask for a review. */
import type { Finding } from "../lib/api-types";

const PERSONAL = new Set(["personal_column", "phone_numbers", "email_addresses", "precise_coordinates", "small_groups"]);

/** "1 value is" / "1,200 values are". */
const are = (count: number, noun: string) => `${count.toLocaleString("en")} ${noun}${count === 1 ? " is" : "s are"}`;
const have = (count: number, noun: string) => `${count.toLocaleString("en")} ${noun}${count === 1 ? " has" : "s have"}`;
const look = (count: number, noun: string) => `${count.toLocaleString("en")} ${noun}${count === 1 ? " looks" : "s look"}`;

const SAY: Record<Finding["check"], (count: number) => string> = {
  personal_column: () => "its name suggests personal data",
  phone_numbers: (c) => `${look(c, "value")} like phone numbers`,
  email_addresses: (c) => `${look(c, "value")} like email addresses`,
  precise_coordinates: (c) => `${are(c, "coordinate")} precise enough to find a home`,
  small_groups: (c) => `${are(c, "row")} in groups so small that people in them could be recognised`,
  empty: (c) => `${are(c, "value")} empty`,
  not_type: (c) => `${c.toLocaleString("en")} ${c === 1 ? "value doesn't" : "values don't"} match the column's type`,
  units_in_numbers: (c) => `${have(c, "number")} a unit written in ${c === 1 ? "it" : "them"}`,
  spelling_variants: (c) => `${look(c, "value")} like another spelling of the same thing`,
  out_of_range: (c) => `${are(c, "value")} far outside the usual range`,
  blank_header: () => "this column has no header",
  summary_rows: (c) => `${look(c, "row")} like totals or summaries`,
  duplicate_rows: (c) => `${are(c, "row")} an exact copy of another row`,
  implausible_dates: (c) => `${are(c, "date")} before 1900 or in the future`,
  impossible_coordinates: (c) => `${are(c, "coordinate")} impossible (beyond 90° or 180°)`,
  outside_coverage: (c) => `${are(c, "point")} outside the dataset's map box`,
};

export type Said = { text: string; column?: string; words: string; personal: boolean; examples: string[] };

/** "yield_kg: 3 values don't match the column's type". Personal-data examples are never shown, even masked. */
export function said(finding: Finding): Said {
  const words = SAY[finding.check](finding.count);
  const personal = PERSONAL.has(finding.check);
  return {
    text: finding.column ? `${finding.column}: ${words}` : words.charAt(0).toUpperCase() + words.slice(1),
    column: finding.column ?? undefined,
    words,
    personal,
    examples: personal ? [] : finding.examples,
  };
}
