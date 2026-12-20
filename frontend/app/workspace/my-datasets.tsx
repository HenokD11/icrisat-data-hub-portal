import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useHydrated } from "../components/form";
import type { Dataset } from "../dataset/words";
import { DatasetRow, NeedsYou, type VersionResult } from "./dataset-row";
import { MyEmpty } from "./my-empty";
import { NEEDS_YOU, summary } from "./summary";

/** The page at a glance: one tile per count, each a jump link to its group. What waits on you is warm. */
export function Summary({ mine }: { mine: Dataset[] }) {
  const parts = summary(mine);
  if (!parts.length) return null;
  return (
    <ul className="plain my-stats" aria-label="Your datasets at a glance">
      {parts.map((part) => (
        <li key={part.group}>
          <a href={`#group-${part.group}`} className={`stat ${NEEDS_YOU.includes(part.group) ? "needs" : part.group}`}>
            <strong>{part.count}</strong> <span>{part.words}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

// In the order they need the owner: what came back first, what is out of their hands last.
const GROUPS: [Dataset["status"], string][] = [
  ["returned", "Changes requested"],
  ["draft", "Drafts"],
  ["submitted", "In review"],
  ["published", "Published"],
  ["withdrawn", "Withdrawn"],
];
const FIRST = 10; // a long group shows this many until "Show all"
const FILTER_FROM = 8; // fewer datasets than this need no filter box

const changed = (d: Dataset) => d.status_at ?? d.updated_at;
// Newest first: what just changed is what the owner came to see, and stays above "Show all".
const newestFirst = (a: Dataset, b: Dataset) => changed(b).localeCompare(changed(a));

type Shared = { result: VersionResult; query: string };

function plural(count: number, one: string, many: string) {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function Items({ status, group, result, showAll }: { status: Dataset["status"]; group: Dataset[]; result: VersionResult; showAll: boolean }) {
  const shown = showAll ? group : group.slice(0, FIRST);
  return (
    <ul className={NEEDS_YOU.includes(status) ? "plain needs-you-list" : "plain dataset-rows"}>
      {shown.map((dataset) =>
        NEEDS_YOU.includes(dataset.status) ? <NeedsYou key={dataset.id} dataset={dataset} /> : <DatasetRow key={dataset.id} dataset={dataset} result={result} />,
      )}
    </ul>
  );
}

/** A long list: the first ten, then "Show all", a link (?all=draft) so the server renders the same list the browser
 * keeps: nothing collapses after the page loads, and it works without JavaScript. */
function LongList(props: { status: Dataset["status"]; group: Dataset[]; result: VersionResult; filtered: boolean }) {
  const [params] = useSearchParams();
  const showAll = params.get("all") === props.status || props.filtered || props.group.length <= FIRST;
  return (
    <>
      <Items {...props} showAll={showAll} />
      {showAll ? null : (
        <Link to={`?all=${props.status}#group-${props.status}`} className="show-all">
          Show all {props.group.length}
        </Link>
      )}
    </>
  );
}

function Group({ status, heading, mine, result, query }: { status: Dataset["status"]; heading: string; mine: Dataset[] } & Shared) {
  const needle = query.trim().toLowerCase();
  const group = mine.filter((d) => d.status === status && (d.metadata.title ?? "").toLowerCase().includes(needle)).sort(newestFirst);
  if (!group.length) return null;
  const list = <LongList status={status} group={group} result={result} filtered={!!needle} />;
  return (
    <section aria-labelledby={`group-${status}`} className="dataset-group">
      <h2 id={`group-${status}`}>{`${heading} (${String(group.length)})`}</h2>
      {/* Withdrawn ones are out of the owner's hands: folded away unless asked for. The heading already says how many. */}
      {status === "withdrawn" && !needle ? (
        <details className="fold">
          <summary>
            Show<span className="visually-hidden"> {plural(group.length, "withdrawn dataset", "withdrawn datasets")}</span>
          </summary>
          {list}
        </details>
      ) : (
        list
      )}
    </section>
  );
}

/** Filters the owner's datasets by title as they type; it needs JavaScript, so it shows only once the page has it. */
function FilterBox({ query, setQuery }: { query: string; setQuery: (value: string) => void }) {
  const clear = () => {
    setQuery("");
    document.getElementById("my-filter")?.focus();
  };
  // The box filters as you type, so its end shows a magnifier, then turns into a way to clear it.
  return (
    <p className="field my-filter">
      <label htmlFor="my-filter">Filter my datasets</label>
      <span className="filter-row">
        <input id="my-filter" type="search" value={query} placeholder="Type part of a title" onChange={(event) => { setQuery(event.target.value); }} />
        {query ? (
          <button type="button" className="filter-end filter-clear" aria-label="Clear the filter" onClick={clear} />
        ) : (
          <span className="filter-end" aria-hidden="true" />
        )}
      </span>
    </p>
  );
}

function Found({ mine, query }: { mine: Dataset[]; query: string }) {
  const needle = query.trim().toLowerCase();
  const count = mine.filter((d) => (d.metadata.title ?? "").toLowerCase().includes(needle)).length;
  return (
    <p role="status" className="no-results">
      {needle ? (count ? `${plural(count, "dataset matches", "datasets match")}.` : `No dataset title contains “${query.trim()}”.`) : null}
    </p>
  );
}

/** The owner's datasets by status: the ones that need them as cards, the rest as compact rows. */
export function MyDatasets({ mine, result }: { mine: Dataset[]; result: VersionResult }) {
  const hydrated = useHydrated();
  const [query, setQuery] = useState("");
  if (!mine.length) return <MyEmpty />;
  return (
    <>
      {hydrated && mine.length >= FILTER_FROM ? (
        <>
          <FilterBox query={query} setQuery={setQuery} />
          <Found mine={mine} query={query} />
        </>
      ) : null}
      {GROUPS.map(([status, heading]) => (
        <Group key={status} status={status} heading={heading} mine={mine} result={result} query={query} />
      ))}
    </>
  );
}
