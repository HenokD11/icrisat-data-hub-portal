/** The words shown for statuses, access levels and dates (FRONTEND_REQUIREMENTS §5): a word, never colour alone. */
import type { DatasetOut } from "../lib/api-types";

export type Dataset = DatasetOut;

export const STATUS: Record<Dataset["status"], string> = {
  draft: "Draft",
  submitted: "In review",
  returned: "Changes requested",
  published: "Published",
  withdrawn: "Withdrawn",
};

type Level = NonNullable<Dataset["metadata"]["access_level"]>;

export const ACCESS: Record<Level, { word: string; who: string }> = {
  open: { word: "Open", who: "Anyone can download the data." },
  cgiar: { word: "CGIAR only", who: "People signed in with a CGIAR account can download the data." },
  organisation: { word: "Organisation only", who: "Members of the owner's organisation can download the data." },
  restricted: { word: "Restricted", who: "Only people the owner gives access to can download the data." },
};

/** A file's API path for this record's version, e.g. `/datasets/{id}/files/plots.csv/content?version=1.0`. */
export function filePath(dataset: Dataset, name: string, rest = ""): string {
  return `/datasets/${dataset.id}/files/${encodeURIComponent(name)}${rest}?version=${dataset.version}`;
}

/** The API's link check ("ok", "not checked: …", "refused: …" or "broken: …") as a word. */
export function linkStatus(status: string): string {
  if (status === "ok") return "Working";
  return status.startsWith("not checked") ? "Not checked" : "Not working";
}

// UTC, so the server and the browser print the same day.
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Mar 14, 2025" (as on the World Bank Data Catalog: month as a word, so no day/month mix-up) from an ISO date or date-time. */
export function day(iso: string): string {
  return DAY.format(new Date(iso));
}

/** The embargo's badge while it is in force, which the API marks with embargo_reason. */
export function embargoWord(dataset: Dataset): string | null {
  if (!dataset.embargo_reason) return null;
  return dataset.embargo_until ? `Embargoed until ${day(dataset.embargo_until)}` : "Embargoed";
}

type FieldType = "integer" | "number" | "date" | "string";

export const TYPE: Record<FieldType, string> = { integer: "Whole number", number: "Number", date: "Date", string: "Text" };

// The record's fields by the name the upload form gives them; anything else shows its own name.
const FIELD: Record<string, string> = {
  title: "Title",
  description: "Description",
  authors: "Authors",
  issue_date: "Issue date",
  type: "Type",
  licence: "Licence",
  access_level: "Access level",
  access_conditions: "Access conditions",
  category_id: "Category",
  contact: "Contact",
  personal_data: "Personal data",
  subjects: "Subjects",
  countries: "Countries",
  languages: "Languages",
  place: "Place",
  start_date: "Start date",
  end_date: "End date",
  collection: "How it was collected",
  limitations: "Limitations",
  biases: "Biases",
  intended_uses: "Intended uses",
};

export function fieldName(key: string): string {
  return FIELD[key] ?? key.replaceAll("_", " ");
}

const SIZE = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

/** "2.4 MB" */
export function size(bytes: number): string {
  const units = ["bytes", "kB", "MB", "GB"];
  const power = Math.min(Math.floor(Math.log10(Math.max(bytes, 1)) / 3), units.length - 1);
  return `${SIZE.format(bytes / 1000 ** power)} ${units[power] ?? "bytes"}`;
}
