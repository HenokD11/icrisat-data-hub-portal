/** Workspace pages: signed-in only, and the dataset must be one the API shows this user. */
import { redirect } from "react-router";
import type { CategoryOut, DatasetOut, FileDetail, Me, MessageOut, TableOut } from "../../lib/api-types";
import { ApiError } from "../../lib/errors";
import { pagePath } from "../../lib/safe";
import { sessionUser } from "./auth.server";
import { apiGet } from "./client.server";

/** The signed-in user; anyone else goes to sign-in and comes back here afterwards. */
export async function signedIn(request: Request): Promise<Me> {
  const me = await sessionUser(request);
  if (me) return me;
  const { pathname, search } = new URL(request.url);
  throw redirect(`/sign-in?next=${encodeURIComponent(pagePath(pathname, search))}`);
}

/** The dataset as this user sees it; one they may not see is a 404, never a 403 (docs/PORTAL.md). */
export async function visibleDataset(request: Request, id: string): Promise<DatasetOut> {
  try {
    return await apiGet<DatasetOut>(request, `/datasets/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 422].includes(error.status)) throw new Response(null, { status: 404 });
    throw error;
  }
}

/** The review thread is for the owner and the dataset's reviewers; anyone else gets a 404, never a 403. */
export async function reviewThread(request: Request, id: string): Promise<MessageOut[]> {
  try {
    return await apiGet<MessageOut[]>(request, `/datasets/${id}/messages`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) throw new Response(null, { status: 404 });
    throw error;
  }
}

/** Active categories, for the category choice. */
export async function activeCategories(request: Request): Promise<CategoryOut[]> {
  return (await apiGet<CategoryOut[]>(request, "/categories")).filter((category) => category.active);
}

/** Each file's tables (empty for a Word file), for the file list and the data dictionary. */
export async function fileTables(request: Request, dataset: DatasetOut): Promise<Record<string, TableOut[]>> {
  const details = await Promise.all(
    dataset.files.map((file) => apiGet<FileDetail>(request, `/datasets/${dataset.id}/files/${encodeURIComponent(file.name)}`)),
  );
  return Object.fromEntries(details.map((detail) => [detail.name, detail.tables]));
}
