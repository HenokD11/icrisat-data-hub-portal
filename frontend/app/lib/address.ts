/** What readers copy into their tools; a local address would only work on this machine, so it becomes a placeholder. */
export const ADDRESS_PLACEHOLDER = "https://YOUR_HUB_ADDRESS";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/** The hub's address as shown in examples: the real one in production, a placeholder on a developer's machine. */
export function shownOrigin(origin: string): string {
  return LOCAL.has(new URL(origin).hostname) ? ADDRESS_PLACEHOLDER : origin;
}

/** The address the reader used. Behind the TLS proxy the portal itself is reached over plain http, so the proxy's
 * X-Forwarded-Proto says whether the reader came over https. Only an upgrade to https is taken from it. */
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto === "https") url.protocol = "https:";
  return url.origin;
}
