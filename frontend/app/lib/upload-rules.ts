/** What the API accepts as a file (backend files.py), checked before the bytes are sent. */

export const MAX_BYTES = 200 * 1024 * 1024;
export const ACCEPT = ".csv,.xlsx,.xls,.docx";
// Python's \w matches letters and digits of any script, so JavaScript needs \p{L}\p{M}\p{N}.
const NAME = /^[\p{L}\p{M}\p{N}_\- .()]+\.(csv|xlsx|xls|docx)$/iu;

type File_ = { name: string; size: number };

// In order: the first rule a file breaks is the sentence shown.
const RULES: [broken: (file: File_) => boolean, sentence: string][] = [
  [(f) => !/\.(csv|xlsx|xls|docx)$/i.test(f.name), "Only CSV, Excel (.xlsx, .xls) and Word (.docx) files can be uploaded."],
  [(f) => f.name.length > 255 || !NAME.test(f.name), "Rename this file using only letters, numbers, spaces and - _ . ( ), then upload it again."],
  [(f) => f.size === 0, "This file is empty."],
  [(f) => f.size > MAX_BYTES, "This file is over 200 MB. Split it or contact the hub team."],
];

/** Why the API would refuse this file, in a plain sentence, or null when it may be sent. */
export function fileProblem(file: File_): string | null {
  return RULES.find(([broken]) => broken(file))?.[1] ?? null;
}

/** A starting title from a file name: "plot_yield_2024.csv" becomes "Plot yield 2024". */
export function suggestTitle(fileName: string): string {
  const words = fileName.replace(/\.[^.]+$/, "").replace(/[_\-.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Bytes as people read them: 950 B, 12 KB, 4.2 MB. */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
