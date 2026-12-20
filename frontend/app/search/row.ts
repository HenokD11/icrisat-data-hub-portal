/** Pure helpers for a search result row (screen 1 in docs/PORTAL.md): its formats and its summary. */

/** "CSV", "XLSX"… from the file names, once each, plus "Link" for data held elsewhere. */
export function formats(files: string[], links: number): string[] {
  const kinds = files.map((name) => (name.includes(".") ? (name.split(".").pop() ?? "").toUpperCase() : "File"));
  return [...new Set(kinds), ...(links ? ["Link"] : [])];
}

const SUMMARY = 200; // characters

/** The description's opening, cut at a word, for rows the search words did not match inside. */
export function summary(description: string | null | undefined): string | null {
  const text = (description ?? "").trim().replace(/\s+/g, " ");
  if (!text) return null;
  if (text.length <= SUMMARY) return text;
  const cut = text.slice(0, SUMMARY);
  const space = cut.lastIndexOf(" ");
  return `${space > 0 ? cut.slice(0, space) : cut}…`;
}

/** "Showing 21–40 of 112" for a page of a search; null when everything fits on one page. */
export function showing(page: number, total: number, size: number): string | null {
  if (total <= size) return null;
  const first = (page - 1) * size + 1;
  return `Showing ${String(first)}–${String(Math.min(first + size - 1, total))} of ${String(total)}`;
}

/** Results per portal page. */
export const PAGE = 10;
const API_PAGE = 20; // GET /search returns 20 a page and takes no page size

/** Which API page holds portal page n, and how many of its hits come before it.
 * shortcut: two portal pages per API page, upgrade when GET /search takes a page size. */
export function apiPage(page: number): { page: number; skip: number } {
  const first = (page - 1) * PAGE;
  return { page: Math.floor(first / API_PAGE) + 1, skip: first % API_PAGE };
}

/** The page links to show: the first, the last, and two either side of the current one; null marks a gap ("…"). */
export function pageList(page: number, last: number): (number | null)[] {
  const near = (n: number) => n === 1 || n === last || Math.abs(n - page) <= 2;
  const shown = Array.from({ length: last }, (_, i) => i + 1).filter(near);
  return shown.flatMap((n, i) => (n - (shown[i - 1] ?? n) > 1 ? [null, n] : [n]));
}
