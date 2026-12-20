/** BibTeX and RIS for reference managers (Zotero, Mendeley, EndNote), as Zenodo, Dataverse and Figshare offer.
 * Built from the record and the API's citation, which always ends "Version X. Publisher. Address" (backend datasets.py). */
import type { Dataset } from "./words";

interface Parts {
  authors: string[];
  title: string;
  year: string;
  version: string;
  publisher: string;
  url: string;
}

export function parts(dataset: Dataset): Parts {
  const { citation, version, metadata } = dataset;
  const end = citation.lastIndexOf(" ");
  const from = citation.lastIndexOf(`Version ${version}. `);
  const publisher = from < 0 ? "" : citation.slice(from + `Version ${version}. `.length, end).replace(/\.$/, "");
  return {
    authors: metadata.authors.map((author) => author.name),
    title: metadata.title ?? "Untitled",
    year: metadata.issue_date?.slice(0, 4) ?? "",
    version,
    publisher,
    url: citation.slice(end + 1),
  };
}

const braced = (text: string) => text.replace(/[{}\\]/g, "");

export function bibtex(dataset: Dataset): string {
  const p = parts(dataset);
  const fields = [
    ["author", p.authors.join(" and ")],
    ["title", p.title],
    ["year", p.year],
    ["version", p.version],
    ["publisher", p.publisher],
    ["url", p.url],
  ].filter(([, value]) => value);
  const body = fields.map(([key, value]) => `  ${key ?? ""} = {${braced(value ?? "")}}`).join(",\n");
  return `@misc{hub_${dataset.id.slice(0, 8)},\n${body}\n}\n`;
}

export function ris(dataset: Dataset): string {
  const p = parts(dataset);
  const lines = [
    ["TY", "DATA"],
    ...p.authors.map((name) => ["AU", name]),
    ["TI", p.title],
    ["PY", p.year],
    ["ET", p.version],
    ["PB", p.publisher],
    ["UR", p.url],
  ].filter(([, value]) => value);
  return [...lines.map(([tag, value]) => `${tag ?? ""}  - ${value ?? ""}`), "ER  - ", ""].join("\r\n");
}

/** A link that downloads text without JavaScript. */
export const textFile = (type: string, text: string) => `data:${type};charset=utf-8,${encodeURIComponent(text)}`;
