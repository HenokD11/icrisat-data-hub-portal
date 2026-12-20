/** A small syntax highlighter for the hub's own examples: enough colour to read them as code, no dependency. */
export type Lang = "shell" | "json" | "python";
type Kind = "plain" | "command" | "flag" | "string" | "key" | "number" | "keyword" | "punct" | "placeholder";
export type Piece = { text: string; kind: Kind };

const RULES: Record<Lang, RegExp> = {
  shell: /(?<command>^[a-z][\w-]*)|(?<string>"[^"\n]*")|(?<flag>(?<=\s)--?[a-zA-Z][\w-]*)/gm,
  json: /(?<key>"[^"\n]*")(?=\s*:)|(?<string>"[^"\n]*")|(?<number>-?\b\d+(?:\.\d+)?\b)|(?<keyword>\b(?:true|false|null)\b)|(?<punct>[{}[\],:])/g,
  python: /(?<string>f?"[^"\n]*"|f?'[^'\n]*')|(?<keyword>\b(?:import|from|as)\b)|(?<number>\b\d+\b)/g,
};

/** What the reader puts their own value in place of, or an environment variable: $HUB_TOKEN, YOUR_TOKEN. */
const PLACEHOLDER = /(?<placeholder>\$[A-Z_]{2,}|YOUR_[A-Z_]+)/g;

const kindOf = (groups: Record<string, string | undefined> = {}): Kind =>
  (Object.entries(groups).find(([, text]) => text !== undefined)?.[0] ?? "plain") as Kind;

function split(code: string, rule: RegExp): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const match of code.matchAll(rule)) {
    if (match.index > at) out.push({ text: code.slice(at, match.index), kind: "plain" });
    out.push({ text: match[0], kind: kindOf(match.groups) });
    at = match.index + match[0].length;
  }
  if (at < code.length) out.push({ text: code.slice(at), kind: "plain" });
  return out;
}

/** Placeholders stand out inside plain text and strings alike. */
function placeholders(piece: Piece): Piece[] {
  if (piece.kind !== "plain" && piece.kind !== "string") return [piece];
  return split(piece.text, PLACEHOLDER).map((part) => (part.kind === "plain" ? { ...part, kind: piece.kind } : part));
}

export function highlight(code: string, lang: Lang): Piece[] {
  return split(code, RULES[lang]).flatMap(placeholders);
}
