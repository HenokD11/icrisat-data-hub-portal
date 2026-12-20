/** The search parameters the API takes; anything else in the address is dropped. */
export const PARAMS = ["q", "category", "access", "format", "organisation", "country", "year", "licence", "page"] as const;

/** The search parameters a 422 names (`loc: ["query", key]`); anything else in `details` is ignored, never shown. */
export function badKeys(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  const keys = details.map((item: unknown) => {
    const loc = (item as { loc?: unknown } | null)?.loc;
    return Array.isArray(loc) && loc[0] === "query" ? String(loc[1]) : "";
  });
  return [...new Set(keys.filter((key) => (PARAMS as readonly string[]).includes(key)))];
}
