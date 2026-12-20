/**
 * A search snippet as text pieces, never HTML. The API escapes the text (Python's html.escape)
 * and wraps matches in <mark>; we split on the marks and undo only that escaping, so React
 * renders every piece as plain text.
 */
export type Piece = { text: string; marked: boolean };

const ESCAPES: [RegExp, string][] = [
  [/&lt;/g, "<"],
  [/&gt;/g, ">"],
  [/&quot;/g, '"'],
  [/&#x27;/g, "'"],
  [/&amp;/g, "&"], // last, so "&amp;lt;" stays "&lt;"
];

function unescape(text: string): string {
  return ESCAPES.reduce((out, [pattern, char]) => out.replace(pattern, char), text);
}

export function pieces(snippet: string): Piece[] {
  let marked = false;
  const out: Piece[] = [];
  for (const part of snippet.split(/(<mark>|<\/mark>)/)) {
    if (part === "<mark>" || part === "</mark>") marked = part === "<mark>";
    else if (part) out.push({ text: unescape(part), marked });
  }
  return out;
}
