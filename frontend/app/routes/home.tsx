import { Link, data, useNavigation } from "react-router";
import { useSignedIn } from "../dataset/record";
import { Filters, PARAM_LABELS, withFilter } from "../search/filters";
import { Results } from "../search/results";
import { PAGE, pageList, showing } from "../search/row";
import { SearchForm } from "../search/search-form";
import { WaysIn } from "../search/ways-in";
import { EmptyHub, NoResults } from "../search/empty";
import { FieldArt } from "../components/field-art";
import type { SearchOut } from "../lib/api-types";
import { type Names, publishedTotal, readSearch, searchQuery } from "../server/api/search.server";
import type { Route } from "./+types/home";

export async function loader({ request }: Route.LoaderArgs) {
  const { found, dropped, query, names } = await readSearch(request, searchQuery(new URL(request.url)));
  const published = await publishedTotal(request, found, query);
  // 503 while the API is down, so monitoring sees it; the page still keeps the search box.
  return data({ found, dropped, names, published, query: query.toString() }, { status: found === "unavailable" ? 503 : 200 });
}

export const meta: Route.MetaFunction = ({ loaderData }) => {
  const words = new URLSearchParams(loaderData.query).get("q");
  return [
    {
      title: words ? `${words}: search · ICRISAT Data Hub` : "ICRISAT Data Hub",
    },
    {
      name: "description",
      content: "Research data from ICRISAT and its partners.",
    },
  ];
};

/** The address of page n of this search; page 1 is the address without a page. */
const pageTo = (query: URLSearchParams, n: number) => withFilter(query, "page", n > 1 ? String(n) : null);

function PageNumber({ query, n, page }: { query: URLSearchParams; n: number | null; page: number }) {
  if (n === null) return <li aria-hidden="true">…</li>;
  return (
    <li>
      <Link to={pageTo(query, n)} aria-label={`Page ${String(n)}`} aria-current={n === page ? "page" : undefined}>
        {n}
      </Link>
    </li>
  );
}

/** Previous or Next, when there is such a page. */
function Step({ query, n, last, rel }: { query: URLSearchParams; n: number; last: number; rel: "prev" | "next" }) {
  if (n < 1 || n > last) return null;
  return (
    <Link to={pageTo(query, n)} rel={rel}>
      {rel === "prev" ? "Previous" : "Next"}
      <span className="visually-hidden"> page</span>
    </Link>
  );
}

/** Previous, the page numbers (first, last, neighbours, gaps) and Next: plain links, so paging works without JavaScript. */
function Pages({ query, total }: { query: URLSearchParams; total: number }) {
  const page = Number(query.get("page") ?? 1);
  const last = Math.ceil(total / PAGE);
  if (last <= 1 || !Number.isInteger(page)) return null;
  return (
    <nav aria-label="Pages" className="pages">
      <Step query={query} n={page - 1} last={last} rel="prev" />
      <ul className="plain">
        {pageList(page, last).map((n, i) => (
          <PageNumber key={n ?? `gap-${String(i)}`} query={query} n={n} page={page} />
        ))}
      </ul>
      <span className="pages-of">{`Page ${String(page)} of ${String(last)}`}</span>
      <Step query={query} n={page + 1} last={last} rel="next" />
    </nav>
  );
}

/** Grey bars where the results will be, while a search loads (docs/PORTAL.md: loading is a skeleton). */
function Skeleton() {
  return (
    <ul className="skeleton" aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <li key={n}>
          <span />
          <span />
        </li>
      ))}
    </ul>
  );
}

/** The API found nothing for the words as typed, so the results are for its suggestion. */
function Suggested({ query, better }: { query: URLSearchParams; better: string }) {
  return (
    <p>
      {`No datasets match "${query.get("q") ?? ""}". Showing results for `}
      <Link to={withFilter(query, "q", better)}>{better}</Link>.
    </p>
  );
}

/** "Showing 21–40 of 112", from the API's total; only when there is more than one page. */
function Showing({ query, total }: { query: URLSearchParams; total: number }) {
  const text = showing(Number(query.get("page") ?? 1), total, PAGE);
  return text ? <p className="muted">{text}</p> : null;
}

/** "23 datasets available", or "3 datasets for "sorghum"": the number leads, the words say what it counts. */
function Total({ query, total }: { query: URLSearchParams; total: number }) {
  const words = query.get("q")?.trim();
  return (
    <div className="results-count">
      <h2>
        <strong>{total}</strong> {total === 1 ? "dataset" : "datasets"} {words ? `for "${words}"` : "available"}
      </h2>
      <Showing query={query} total={total} />
    </div>
  );
}

function Hits({ found, query, names, published }: { found: SearchOut; query: URLSearchParams; names: Names; published: number }) {
  const better = found.did_you_mean;
  return (
    <>
      <Total query={query} total={found.total} />
      {better ? <Suggested query={query} better={better} /> : null}
      {found.total ? (
        <div className="as-cards as-list">
          <Results hits={found.hits} names={names} />
        </div>
      ) : (
        <NoResults query={query} published={published} />
      )}
      <Pages query={query} total={found.total} />
    </>
  );
}

function Found({ found, query, names, busy, published }: { found: SearchOut; query: URLSearchParams; names: Names; busy: boolean; published: number }) {
  return (
    <div className="search-layout">
      <Filters facets={found.facets} query={query} names={names} total={found.total} />
      <section aria-label="Results" aria-busy={busy}>
        {busy ? <Skeleton /> : <Hits found={found} query={query} names={names} published={published} />}
      </section>
    </div>
  );
}

/** A shared link with a filter the API refused: the results leave it out and say so. */
function Dropped({ keys }: { keys: string[] }) {
  if (!keys.length) return null;
  const names = keys.map((key) => PARAM_LABELS[key] ?? key).join(", ");
  return (
    <p className="form-error" role="alert">
      {keys.length === 1 ? `This link has a filter that isn't valid: ${names}. ` : `This link has filters that aren't valid: ${names}. `}
      The results below leave {keys.length === 1 ? "it" : "them"} out.
    </p>
  );
}

function Unavailable({ query }: { query: URLSearchParams }) {
  return (
    <p className="form-error" role="alert">
      Search isn&apos;t available right now. Try again in a minute. <Link to={`/?${query.toString()}`}>Search again</Link>
    </p>
  );
}

type View = {
  found: SearchOut | "unavailable";
  query: URLSearchParams;
  names: Names;
  busy: boolean;
  published: number;
};

/** Every published dataset with its filters, newest first, or the empty hub with no filters (PORTAL.md principle 8). */
function Body({ found, query, names, busy, published }: View) {
  if (found === "unavailable") return <Unavailable query={query} />;
  if (!busy && !query.size && !found.total) return <EmptyHub />;
  return <Found found={found} query={query} names={names} busy={busy} published={published} />;
}

/** True while a search on this page loads, so a slow connection still shows something happened. */
function useSearching(): boolean {
  const navigation = useNavigation();
  return navigation.state === "loading" && navigation.location.pathname === "/";
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { found, names, dropped, published } = loaderData;
  const query = new URLSearchParams(loaderData.query);
  const searching = useSearching();
  const signedIn = useSignedIn();
  return (
    <>
      <div className="home-band">
        <div className="home-band-text">
          <h1>Find research data</h1>
          <p className="lead">
            Trials, surveys and measurements from ICRISAT and its partners across the drylands of Africa and Asia.
          </p>
          <SearchForm query={query} />
        </div>
        <FieldArt />
      </div>
      <p role="status" className="visually-hidden">
        {searching ? "Searching…" : ""}
      </p>
      {query.size || signedIn ? null : <WaysIn published={published} />}
      <Dropped keys={dropped} />
      <Body found={found} query={query} names={names} busy={searching} published={published} />
    </>
  );
}
