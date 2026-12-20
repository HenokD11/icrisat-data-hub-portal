/** The review queue's words: how long each version has waited, and the queue in one line. */
const DAY_MS = 86_400_000;

export function waited(since: string, now: string): string {
  const days = Math.max(0, Math.floor((Date.parse(now) - Date.parse(since)) / DAY_MS));
  if (days === 0) return "today";
  return days === 1 ? "1 day" : `${String(days)} days`;
}

/** "3 waiting, oldest first · the oldest has waited 5 days"; the API lists the oldest first. */
export function queueLine(sinces: (string | null | undefined)[], now: string): string {
  const oldest = sinces.find(Boolean);
  const count = `${String(sinces.length)} waiting, oldest first`;
  const longest = oldest ? waited(oldest, now) : "today";
  return longest === "today" ? count : `${count} · the oldest has waited ${longest}`;
}
