/**
 * Writes go from the browser to the API (docs/PORTAL.md): the session cookie rides along and
 * every write carries X-CSRF-Token. Call these only from browser code (clientAction, handlers).
 */
import { ApiError, toApiError } from "./errors.ts";

let csrf: string | null = null; // from sign-in, or fetched on the first csrf_failed

/** Keep the token sign-in returned, so the next write needs no extra round trip. */
export function rememberCsrf(token: string | null) {
  csrf = token;
}

/** The current CSRF token, or null before one is known (the first write then refreshes it). */
export function csrfToken(): string | null {
  return csrf;
}

/** fetch on the API; a request that never arrives (offline) is an ApiError too. */
async function send(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`/api/v1${path}`, init);
  } catch {
    throw new ApiError(0, "network_error", null);
  }
}

async function refreshCsrf() {
  const me = await send("/auth/me", { headers: { Accept: "application/json" } });
  if (!me.ok) throw await toApiError(me);
  rememberCsrf(((await me.json()) as { csrf_token: string | null }).csrf_token);
}

/** Fetch the token when this page has none yet (after a reload), before a write too big to send twice. */
export async function ensureCsrf(): Promise<void> {
  if (!csrf) await refreshCsrf();
}

/** Run a write; when the API says the CSRF token is stale, fetch a fresh one and try once more. */
export async function withFreshCsrf<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "csrf_failed")) throw error;
    await refreshCsrf();
    return write();
  }
}

function writeHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json" };
  if (csrf) headers["X-CSRF-Token"] = csrf;
  return headers;
}

async function write(method: string, path: string, body: unknown): Promise<unknown> {
  const init: RequestInit = { method, headers: writeHeaders() };
  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await send(path, init);
  if (!response.ok) throw await toApiError(response);
  return response.status === 204 ? null : response.json();
}

/** POST, PUT, PATCH or DELETE JSON; a failed response throws an ApiError. */
export function apiWrite(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<unknown> {
  return withFreshCsrf(() => write(method, path, body));
}

export function apiPost(path: string, body: unknown = {}): Promise<unknown> {
  return apiWrite("POST", path, body);
}

/** GET from the browser, for data that changes after a write (a new file's tables). */
export async function apiGetFromBrowser<T>(path: string): Promise<T> {
  const response = await send(path, { headers: { Accept: "application/json" } });
  if (!response.ok) throw await toApiError(response);
  return (await response.json()) as T;
}
