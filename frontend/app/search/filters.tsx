/** Filters as links with counts: the API takes one value per filter, and links work without JavaScript. */
import { useState } from "react";
import { Link } from "react-router";
import { useHydrated } from "../components/form";
import { ACCESS } from "../dataset/words";
import { type Item, commonestFirst, matching } from "./facet-values";
import type { Names } from "../server/api/search.server";

const REGION = new Intl.DisplayNames(["en"], { type: "region" });
const TOP = 10; // the commonest values shown at first; the rest wait behind "Show all" and the search box
// Lists of names people look up by name always get the box; the others only once they are long.
const ALWAYS_FIND = new Set<string>(["category", "country"]);
const findable = (facet: Facet, count: number) => (ALWAYS_FIND.has(facet) ? count > 1 : count > TOP);

type Facet = "access" | "category" | "organisation" | "country" | "year" | "format" | "licence";

const FACETS: { key: Facet; label: string }[] = [
  { key: "access", label: "Access" },
  { key: "category", label: "Category" },
  { key: "organisation", label: "Organisation" },
  { key: "country", label: "Country" },
  { key: "year", label: "Year" },
  { key: "format", label: "File format" },
  { key: "licence", label: "Licence" },
];

const LEVELS: Record<string, { word: string } | undefined> = ACCESS;

// How each filter's values read; year and licence read as they are.
/** Each search parameter's name in words, for notices about the address. */
export const PARAM_LABELS: Record<string, string> = { ...Object.fromEntries(FACETS.map(({ key, label }) => [key, label])), q: "Words", page: "Page" };

const WORDS: Partial<Record<Facet, (value: string, names: Names) => string>> = {
  access: (value) => LEVELS[value]?.word ?? value,
  category: (value, names) => names.category[value] ?? "Unknown",
  organisation: (value, names) => names.organisation[value] ?? "Unknown",
  country: (value) => REGION.of(value) ?? value,
  format: (value) => value.toUpperCase(),
};

function facetWord(key: Facet, value: string, names: Names): string {
  return WORDS[key]?.(value, names) ?? value;
}

/** The address with one filter set (or cleared when `value` is null), back on page 1. */
export function withFilter(query: URLSearchParams, key: string, value: string | null): string {
  const next = new URLSearchParams(query);
  next.delete("page");
  if (value === null) next.delete(key);
  else next.set(key, value);
  const text = next.toString();
  return text ? `/?${text}` : "/";
}

type Props = { facets: Record<string, Record<string, number>>; query: URLSearchParams; names: Names; total: number };
type Group = { facet: Facet; label: string; counts: Record<string, number>; query: URLSearchParams; names: Names };

type Where = { facet: Facet; query: URLSearchParams };

function ValueList({ items, facet, query }: Where & { items: Item[] }) {
  return (
    <ul className="plain">
      {items.map(({ value, count, word }) => (
        <li key={value}>
          <Link to={withFilter(query, facet, value)}>{word}</Link> <span className="muted">({count})</span>
        </li>
      ))}
    </ul>
  );
}

/** The commonest values, then the rest behind "Show all": a native fold, so it works without JavaScript. */
function TopAndRest({ items, facet, query }: Where & { items: Item[] }) {
  if (items.length <= TOP) return <ValueList items={items} facet={facet} query={query} />;
  return (
    <>
      <ValueList items={items.slice(0, TOP)} facet={facet} query={query} />
      <details className="fold show-rest">
        <summary>Show all {items.length}</summary>
        <ValueList items={items.slice(TOP)} facet={facet} query={query} />
      </details>
    </>
  );
}

/** Says what found nothing, in the links' own size and ink, so it reads as part of the list. */
function Found({ items, typed, label }: { items: Item[]; typed: string; label: string }) {
  if (!typed.trim() || items.length) return null;
  return <p className="facet-none">{`No ${label.toLowerCase()} matches “${typed.trim()}”.`}</p>;
}

/** One filter's values, each a link with its count. A long one gets a box that narrows the whole list as you type. */
function Values({ facet, counts, query, names, label, at }: Omit<Group, "label"> & { label: string; at: string }) {
  const hydrated = useHydrated();
  const [typed, setTyped] = useState("");
  const items = commonestFirst(counts, (value) => facetWord(facet, value, names));
  if (!hydrated || !findable(facet, items.length)) return <TopAndRest items={items} facet={facet} query={query} />;
  const found = matching(items, typed);
  const id = `${at}-${facet}-find`;
  return (
    <>
      <label htmlFor={id} className="visually-hidden">
        Find a {label.toLowerCase()}
      </label>
      <input id={id} type="search" className="facet-find" value={typed} placeholder={`Find a ${label.toLowerCase()}`} onChange={(e) => { setTyped(e.target.value); }} />
      <div role="status" className="visually-hidden">
        {typed.trim() ? `${String(found.length)} found` : ""}
      </div>
      <Found items={found} typed={typed} label={label} />
      {typed.trim() ? <ValueList items={found} facet={facet} query={query} /> : <TopAndRest items={items} facet={facet} query={query} />}
    </>
  );
}

/** Active filters as chips: each removes only its own parameter; "Clear all" keeps the search words. */
function Chosen({ query, names }: { query: URLSearchParams; names: Names }) {
  const chosen = FACETS.filter(({ key }) => query.has(key));
  if (!chosen.length) return null;
  const words = query.get("q");
  return (
    <>
      <ul className="plain chosen">
        {chosen.map(({ key, label }) => (
          <li key={key} className="chip">
            {label}: {facetWord(key, query.get(key) ?? "", names)}{" "}
            <Link to={withFilter(query, key, null)} aria-label={`Remove the ${label.toLowerCase()} filter`}>
              Remove
            </Link>
          </li>
        ))}
      </ul>
      <p className="clear-filters">
        <Link to={words ? `/?${new URLSearchParams({ q: words }).toString()}` : "/?page=1"}>Clear all filters</Link>
      </p>
    </>
  );
}

/** The filters not yet chosen that have values. */
function open(facets: Props["facets"], query: URLSearchParams) {
  return FACETS.filter(({ key }) => !query.has(key) && Object.keys(facets[key] ?? {}).length);
}

/** Wide screens: every filter's values in a sidebar. Phones: the same links in a tray with the count. The copy for the
 * other screen size is display: none, so assistive technology meets one set. */
export function Filters({ facets, query, names, total }: Props) {
  const groups = open(facets, query);
  // Nothing to narrow and nothing chosen to remove: no sidebar, so an empty result stays a single calm note.
  if (!groups.length && ![...query.keys()].some((key) => key !== "q" && key !== "page")) return null;
  return (
    <nav aria-labelledby="filters-h" className="filters">
      <h2 id="filters-h">Filters</h2>
      <Chosen query={query} names={names} />
      <div className="filter-side">
        {groups.map(({ key, label }) => (
          <section key={key} aria-label={label}>
            <h3>{label}</h3>
            <Values facet={key} counts={facets[key] ?? {}} query={query} names={names} label={label} at="side" />
          </section>
        ))}
      </div>
      <details className="filter-tray">
        <summary>{`Choose filters (${String(total)} ${total === 1 ? "dataset" : "datasets"})`}</summary>
        {groups.map(({ key, label }) => (
          <details key={key}>
            <summary>{label}</summary>
            <Values facet={key} counts={facets[key] ?? {}} query={query} names={names} label={label} at="tray" />
          </details>
        ))}
      </details>
    </nav>
  );
}
