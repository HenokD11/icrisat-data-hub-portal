// What the API says is still missing, by field, with the step that fills it in.
export const MISSING: Record<string, { label: string; step: number }> = {
  files: { label: "At least one file or link", step: 1 },
  title: { label: "Title", step: 2 },
  description: { label: "Description (at least 50 characters)", step: 2 },
  authors: { label: "Authors", step: 2 },
  issue_date: { label: "Issue date", step: 2 },
  type: { label: "Type", step: 2 },
  category_id: { label: "Category", step: 2 },
  contact: { label: "Contact person", step: 2 },
  access_level: { label: "Who can get the data", step: 3 },
  licence: { label: "Licence", step: 3 },
  personal_data: { label: "Personal data answer (and what people agreed to)", step: 3 },
};

const STEP_COUNT = 3; // steps 1-3 fill things in; step 4 only checks

/** How many required things each of steps 1-3 still lacks, in step order. */
export function byStep(missing: string[]): number[] {
  const counts = Array.from({ length: STEP_COUNT }, () => 0);
  for (const field of missing) {
    const step = MISSING[field]?.step ?? 2;
    counts[step - 1] = (counts[step - 1] ?? 0) + 1;
  }
  return counts;
}

/** The missing fields grouped by step, steps in order, for the check page. */
export function grouped(missing: string[]): [step: number, fields: string[]][] {
  return [1, 2, 3].map((step): [number, string[]] => [step, missing.filter((field) => (MISSING[field]?.step ?? 2) === step)]).filter(([, fields]) => fields.length);
}
