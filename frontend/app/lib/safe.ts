/** Rendering rules for values that come from users. */

const HERE = "http://portal.invalid"; // any origin works: only "same origin or not" matters

/** A page path, without the ".data" suffix React Router adds to a client navigation's request. */
export function pagePath(pathname: string, search = ""): string {
  const path = pathname.endsWith(".data") ? pathname.slice(0, -".data".length) || "/" : pathname;
  return path + search;
}

/** A ?next= value as a path on this site; anything that leaves it ("//evil.org", "https://…") is "/". */
export function safeNext(value: string | null): string {
  if (!value?.startsWith("/") || !URL.canParse(value, HERE)) return "/";
  const url = new URL(value, HERE);
  return url.origin === HERE ? pagePath(url.pathname, url.search) + url.hash : "/";
}

/** An address from the API as a link target: web addresses only. Anything else (javascript:, data:, a path) is
 * undefined, and the caller shows the value as text. */
export function safeHref(value: string | null | undefined): string | undefined {
  if (!value || !URL.canParse(value)) return undefined;
  return ["http:", "https:"].includes(new URL(value).protocol) ? value : undefined;
}
