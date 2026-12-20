/** One filter's values for the list: commonest first, each with its words, and the ones matching a typed search. */
export type Item = { value: string; count: number; word: string };

export function commonestFirst(counts: Record<string, number>, word: (value: string) => string): Item[] {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({ value, count, word: word(value) }));
}

/** Matches anywhere in the words, ignoring case and accents ("cote" finds "Côte d'Ivoire"). */
export function matching(items: Item[], typed: string): Item[] {
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const needle = fold(typed.trim());
  return needle ? items.filter((item) => fold(item.word).includes(needle)) : items;
}
