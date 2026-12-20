/** "About this dataset": the record's key facts beside the tabs. A value links to search only where the search API
 * filters on exactly that value (access, licence, country, issue year: backend search.py FACETS); others are text. */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { withFilter } from "../search/filters";
import { ACCESS, type Dataset, day } from "./words";

const REGION = new Intl.DisplayNames(["en"], { type: "region" });
const searchFor = (key: string, value: string) => withFilter(new URLSearchParams(), key, value);

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </>
  );
}

type Level = keyof typeof ACCESS;

/** A fact whose value is also a search filter; nothing when the record has no value. */
function LinkRow({ term, param, value, word }: { term: string; param: string; value: string | null | undefined; word?: (value: string) => string }) {
  if (!value) return null;
  const text = word ? word(value) : value;
  // The name starts with the visible text (WCAG 2.5.3) and says where it goes, unlike the same words elsewhere on the page.
  return (
    <Row term={term}>
      <Link to={searchFor(param, value)} aria-label={`${text}: find datasets with this ${term.toLowerCase()}`}>
        {text}
      </Link>
    </Row>
  );
}

function TextRow({ term, value }: { term: string; value: string | null | undefined }) {
  return value ? <Row term={term}>{value}</Row> : null;
}

function Countries({ codes }: { codes: string[] }) {
  if (!codes.length) return null;
  return (
    <Row term="Countries">
      {codes.map((code, i) => (
        <span key={code}>
          {i ? ", " : null}
          <Link to={searchFor("country", code)} aria-label={`${REGION.of(code.toUpperCase()) ?? code}: find datasets from this country`}>
            {REGION.of(code.toUpperCase()) ?? code}
          </Link>
        </span>
      ))}
    </Row>
  );
}

/** The full issue date; the year links to search, the only part the search API filters on. */
function Issued({ date }: { date: string | null | undefined }) {
  if (!date) return null;
  const year = date.slice(0, 4);
  return (
    <Row term="Issued">
      {day(date).replace(year, "")}
      <Link to={searchFor("year", year)} aria-label={`${year}: find datasets issued this year`}>
        {year}
      </Link>
    </Row>
  );
}
const contactOf = (dataset: Dataset) => dataset.metadata.contact?.name;

export function About({ dataset }: { dataset: Dataset }) {
  const meta = dataset.metadata;
  return (
    <section aria-labelledby="about-h" className="about-panel">
      <h2 id="about-h">About this dataset</h2>
      <dl className="facts">
        <LinkRow term="Access" param="access" value={meta.access_level} word={(level) => ACCESS[level as Level].word} />
        <LinkRow term="Licence" param="licence" value={meta.licence} />
        <Countries codes={meta.countries} />
        <Issued date={meta.issue_date} />
        <TextRow term="Type" value={meta.type} />
        <TextRow term="Contact" value={contactOf(dataset)} />
        <Row term="Metadata">
          <a href={`/api/v1/datasets/${dataset.id}/jsonld`} aria-label="JSON-LD: this record as schema.org metadata">
            JSON-LD
          </a>
          {" · "}
          <a href={`/api/v1/datasets/${dataset.id}/croissant`} aria-label="Croissant: this record as machine-learning metadata">
            Croissant
          </a>
        </Row>
      </dl>
    </section>
  );
}
