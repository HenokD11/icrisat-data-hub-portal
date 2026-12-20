/** What a dataset page loads: the record, and only what its open tab shows. */
import { tabOf } from "../../dataset/tabs";
import { type Dataset, filePath } from "../../dataset/words";
import type { Diff, FileDetail, LinkOut, QueryOut } from "../../lib/api-types";
import { ApiError } from "../../lib/errors";
import { apiGet, apiRead } from "./client.server";

export type Picked = { file: string; table: number };
export type Shelf = { files: FileDetail[]; picked: Picked | null; preview: QueryOut | null } | "denied";
export type Change = { before: string; after: string; diff: Diff | null };

const DIFFS = 5; // shortcut: the five latest changes only; page through them when datasets get long histories

/** The record and its headers, or null when the API says there is none to show (hidden ones are 404s too).
 * Callers check the id and version first, so no 422 is expected here. */
export async function readRecord(request: Request, path: string) {
  try {
    const { body, headers } = await apiRead(request, path);
    return { dataset: body as Dataset, headers };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** The table named in ?file=&table=, if the dataset has it; otherwise the first table. */
function pick(files: FileDetail[], search: URLSearchParams): Picked | null {
  const file = files.find((f) => f.name === search.get("file") && f.tables[Number(search.get("table"))]);
  if (file) return { file: file.name, table: Number(search.get("table")) };
  const first = files.find((f) => f.tables.length);
  return first ? { file: first.name, table: 0 } : null;
}

function previewOf(request: Request, dataset: Dataset, picked: Picked | null): Promise<QueryOut> | null {
  if (!picked) return null;
  return apiGet<QueryOut>(request, filePath(dataset, picked.file, `/tables/${String(picked.table)}/preview`));
}

/**
 * Column profiles, dictionaries and, for the Data tab, one table's first rows.
 * The API decides who may see columns (can_see_columns: not without access, nor for personal data).
 */
async function shelf(request: Request, dataset: Dataset, search: URLSearchParams, withPreview: boolean): Promise<Shelf> {
  if (!dataset.can_see_columns) return "denied";
  const files = await Promise.all(dataset.files.map((f) => apiGet<FileDetail>(request, filePath(dataset, f.name))));
  const picked = pick(files, search);
  return { files, picked, preview: withPreview ? await previewOf(request, dataset, picked) : null };
}

/** What changed into each released version from the one before, newest first. */
function changes(request: Request, dataset: Dataset): Promise<Change[]> {
  const pairs = dataset.released.slice(0, DIFFS).map((after, index) => ({ after, before: dataset.released[index + 1] }));
  return Promise.all(
    pairs.flatMap(({ before, after }) =>
      before
        ? [apiGet<Diff>(request, `/datasets/${dataset.id}/diff?before=${before}&after=${after}`).then((diff) => ({ before, after, diff }), () => ({ before, after, diff: null }))]
        : [],
    ),
  );
}

/** Where linked data lives, only for readers the API lets use the data. */
function addresses(request: Request, dataset: Dataset): Promise<LinkOut[]> {
  if (!dataset.can_download || !dataset.links.length) return Promise.resolve([]);
  return apiGet<LinkOut[]>(request, `/datasets/${dataset.id}/links?version=${dataset.version}`);
}

/** Only what the open tab shows is loaded. */
export async function forTab(request: Request, dataset: Dataset, search: URLSearchParams) {
  const tab = tabOf(search);
  const wantsColumns = tab === "data" || tab === "dictionary";
  return {
    shelf: wantsColumns ? await shelf(request, dataset, search, tab === "data") : null,
    changes: tab === "versions" ? await changes(request, dataset) : [],
    addresses: tab === "files" ? await addresses(request, dataset) : [],
  };
}
