/** How long a token has left, in words, and whether it needs attention. */
const DAY_MS = 86_400_000;
const SOON_DAYS = 7;

export type Left = { state: "expired" | "soon" | "fine"; words: string };

export function left(expiresAt: string, now: number): Left {
  const ms = Date.parse(expiresAt) - now;
  if (ms <= 0) return { state: "expired", words: "expired" };
  const days = Math.round(ms / DAY_MS); // a new 30-day token says "in 30 days", not 29
  const words = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${String(days)} days`;
  return { state: days <= SOON_DAYS ? "soon" : "fine", words };
}
