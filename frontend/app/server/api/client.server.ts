/** Loaders read the API here. GET only: every write goes from the browser with the CSRF header. */
import { toApiError } from "../../lib/errors.ts";
import { API_ORIGIN, API_TIMEOUT_MS, SESSION_COOKIE } from "../config.server.ts";

/** Only the hub's session cookie is passed on; nothing else from the browser reaches the API. */
export function apiHeaders(request: Request): Record<string, string> {
  const cookies = (request.headers.get("Cookie") ?? "").split(/;\s*/);
  const session = cookies.find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
  const accept = { Accept: "application/json" };
  return session ? { ...accept, Cookie: session } : accept;
}

/** An API that can't be reached, timed out or failed inside: every page answers 503 "not available right now". */
function unavailable(path: string, cause: unknown): Response {
  console.error(`GET ${path}: the API is unavailable`, cause);
  return new Response(null, { status: 503, statusText: "Service Unavailable" });
}

/**
 * GET an API path (after /api/v1) as the browser's user, with the API's response headers.
 * A 4xx throws an ApiError for the page to handle; an API that is down throws a 503 Response.
 */
export async function apiRead(request: Request, path: string): Promise<{ body: unknown; headers: Headers }> {
  const response = await fetch(`${API_ORIGIN}/api/v1${path}`, {
    headers: apiHeaders(request),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw unavailable(path, error);
  });
  if (response.ok) return { body: await response.json(), headers: response.headers };
  const error = await toApiError(response);
  if (error.status >= 500) throw unavailable(path, error);
  throw error;
}

/** GET an API path (after /api/v1) as the browser's user; a failed response throws an ApiError. */
export async function apiGet<T>(request: Request, path: string): Promise<T> {
  return (await apiRead(request, path)).body as T;
}

/**
 * Pass a public API address through unchanged (docs/PORTAL.md, "For agents"): the browser's
 * Accept and Authorization go on, and the API's status, body and headers come back.
 */
export async function apiForward(request: Request, path: string, accept?: string): Promise<Response> {
  const headers = apiHeaders(request);
  for (const name of ["Accept", "Authorization"]) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  if (accept) headers.Accept = accept; // a .md or .json address names the format itself
  const response = await fetch(`${API_ORIGIN}/api/v1${path}`, {
    headers,
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  const passed = new Headers(response.headers);
  // fetch has already decoded the body, so these would describe bytes that are no longer sent.
  passed.delete("Content-Encoding");
  passed.delete("Content-Length");
  return new Response(response.body, { status: response.status, headers: passed });
}
