/** What the search page loads: one page of hits, and the names its filters need. */
import type { SearchOut } from "../../lib/api-types";
import { ApiError } from "../../lib/errors";
import { PARAMS, badKeys } from "../../search/params";
import { PAGE, apiPage } from "../../search/row";
import { apiGet } from "./client.server";


// A missing id (e.g. an inactive organisation) reads as undefined, so callers name it themselves.
export type Names = { category: Record<string, string | undefined>; organisation: Record<string, string | undefined> };

function byId(items: { id: string; name: string }[]): Record<string, string | undefined> {
  return Object.fromEntries(items.map((item) => [item.id, item.name]));
}

/** The query the API is sent, from the page's own address. */
export function searchQuery(url: URL): URLSearchParams {
  const query = new URLSearchParams();
  for (const key of PARAMS) {
    const value = url.searchParams.get(key)?.trim();
    if (value) query.set(key, value);
  }
  return query;
}

/** What a search came to: hits, or "unavailable" when the API is down. `dropped` names refused filters that were left out. */
export type Searched = { found: SearchOut | "unavailable"; dropped: string[]; query: URLSearchParams };

type Run = SearchOut | "unavailable" | { refused: string[] };

function refused(run: Run): run is { refused: string[] } {
  return typeof run === "object" && "refused" in run;
}

/** A refused address names what to drop; an API that is down (a 503 Response) keeps the search box on the page. */
function failed(error: unknown): Run {
  if (error instanceof ApiError && error.status === 422) return { refused: badKeys(error.details) };
  if (error instanceof Response || error instanceof ApiError) return "unavailable";
  throw error;
}

/** The portal's page as the API's: a page number it can't read goes as typed, so the API names it as refused. */
function paged(query: URLSearchParams): { sent: URLSearchParams; skip: number } {
  const asked = Number(query.get("page") ?? "1");
  if (!Number.isInteger(asked) || asked < 1) return { sent: query, skip: 0 };
  const { page, skip } = apiPage(asked);
  const sent = new URLSearchParams(query);
  sent.set("page", String(page));
  return { sent, skip };
}

async function run(request: Request, query: URLSearchParams): Promise<Run> {
  const { sent, skip } = paged(query);
  try {
    const found = await apiGet<SearchOut>(request, `/search?${sent}`);
    return { ...found, hits: found.hits.slice(skip, skip + PAGE) };
  } catch (error) {
    return failed(error);
  }
}

function without(query: URLSearchParams, keys: string[]): URLSearchParams {
  const kept = new URLSearchParams(query);
  for (const key of keys) kept.delete(key);
  return kept;
}

/** The words alone, when the API refused the address without naming what. */
async function wordsOnly(request: Request, query: URLSearchParams): Promise<Searched> {
  const words = without(query, [...query.keys()].filter((key) => key !== "q"));
  const found = await run(request, words);
  return { found: refused(found) ? "unavailable" : found, dropped: [...new Set(query.keys())].filter((key) => key !== "q"), query: words };
}

/** A refused address (a hand-edited link) searches again without the parameters the API named. */
async function search(request: Request, query: URLSearchParams): Promise<Searched> {
  const first = await run(request, query);
  if (!refused(first)) return { found: first, dropped: [], query };
  const kept = without(query, first.refused);
  const second = first.refused.length ? await run(request, kept) : first;
  return refused(second) ? wordsOnly(request, query) : { found: second, dropped: first.refused, query: kept };
}

/** Filter names only label the filters; without them the search still runs. */
function names(request: Request, path: string): Promise<Record<string, string | undefined>> {
  return apiGet<{ id: string; name: string }[]>(request, path).then(byId, (error: unknown) => {
    console.error(`GET ${path} failed`, error);
    return {};
  });
}

export async function readSearch(request: Request, query: URLSearchParams) {
  const [searched, category, organisation] = await Promise.all([search(request, query), names(request, "/categories"), names(request, "/organisations")]);
  const all: Names = { category, organisation };
  return { ...searched, names: all };
}

function totalOf(found: Run): number {
  return typeof found === "object" && "total" in found ? found.total : 0;
}

/** How many datasets the hub has published. A search that finds none asks again with no words, so an empty hub is not mistaken for a missed search. */
export async function publishedTotal(request: Request, found: SearchOut | "unavailable", query: URLSearchParams): Promise<number> {
  if (found === "unavailable" || !query.size || found.total) return found === "unavailable" ? 0 : found.total;
  return totalOf(await run(request, new URLSearchParams()));
}
