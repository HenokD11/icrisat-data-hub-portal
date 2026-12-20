/** Server settings, read once from the environment. */

/** Where SSR loaders reach FastAPI; the proxy serves the browser's /api/v1 on the portal's origin. */
export const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:8000";

/** The API's session cookie; the only cookie passed on to the API. */
export const SESSION_COOKIE = "__Host-hub_session";

/** A loader waits this long for the API before the page shows an error. */
export const API_TIMEOUT_MS = 10_000;

/** How long React may stream a page before it gives up. */
export const STREAM_TIMEOUT_MS = 5_000;
