import type { Dataset } from "../dataset/words";

/** The statuses that wait on the owner: shown first, as cards. */
export const NEEDS_YOU: Dataset["status"][] = ["returned", "draft"];

export type Part = { text: string; count: number; words: string; group: Dataset["status"] };

/** "2 drafts · 2 in review · 24 published": the page in one line, each part pointing at its group. */
export function summary(mine: Dataset[]): Part[] {
  const count = (status: Dataset["status"]) => mine.filter((d) => d.status === status).length;
  const drafts = count("draft");
  const parts: [number, string, Dataset["status"]][] = [
    [count("returned"), "changes requested", "returned"],
    [drafts, drafts === 1 ? "draft" : "drafts", "draft"],
    [count("submitted"), "in review", "submitted"],
    [count("published"), "published", "published"],
    [count("withdrawn"), "withdrawn", "withdrawn"],
  ];
  return parts.filter(([n]) => n).map(([n, words, group]) => ({ text: `${String(n)} ${words}`, count: n, words, group }));
}
