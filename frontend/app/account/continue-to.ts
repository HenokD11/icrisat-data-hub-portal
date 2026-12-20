import { safeNext } from "../lib/safe.ts";

/** The address just activated, kept by the activation page for this tab only (never in the URL or history). */
export const ACTIVATED = "hub-activated";

// Longest prefix first: a dataset's own workspace pages before My datasets.
const PLACES: [prefix: string, name: string][] = [
  ["/workspace/new", "start a dataset"],
  ["/workspace/datasets/", "your dataset"],
  ["/workspace", "My datasets"],
  ["/review", "reviews"],
  ["/admin", "Admin"],
  ["/account/tokens", "API tokens"],
  ["/datasets/", "the dataset"],
];

/** Why the sign-in page opened, from its ?next=: where signing in leads. Nothing when it leads home. */
export function continueTo(next: string | null): string | undefined {
  const path = safeNext(next);
  if (path === "/") return undefined;
  const place = PLACES.find(([prefix]) => path.startsWith(prefix));
  return place ? `Then you go straight to ${place[1]}.` : "Then you go back to the page you were on.";
}
