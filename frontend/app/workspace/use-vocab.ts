import { useEffect, useState } from "react";
import { apiGetFromBrowser } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";

const PAUSE_MS = 300; // ask once typing pauses, not on every key
type Found<T> = { words: string; items: T[]; note: string };

/**
 * Matches for the typed words from GET /vocab/{list}. `unavailable` is said when the API answers
 * vocabulary_unavailable (the vocabulary is down, or not set up on this hub).
 */
export function useVocab<T>(list: "agrovoc" | "terminag", words: string, unavailable?: string): Pick<Found<T>, "items" | "note"> {
  const [found, setFound] = useState<Found<T>>({ words: "", items: [], note: "" });
  useEffect(() => {
    if (words.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      apiGetFromBrowser<T[]>(`/vocab/${list}?q=${encodeURIComponent(words)}`).then(
        (items) => { if (current) setFound({ words, items, note: "Nothing matches." }); },
        (error: unknown) => {
          if (!(error instanceof ApiError)) throw error;
          const note = unavailable && error.code === "vocabulary_unavailable" ? unavailable : message(error);
          if (current) setFound({ words, items: [], note });
        },
      );
    }, PAUSE_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [list, words, unavailable]);
  if (words.length < 2) return { items: [], note: "Type at least 2 letters." };
  return found.words === words ? found : { items: [], note: "Searching…" };
}
