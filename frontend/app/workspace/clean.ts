import type { Metadata } from "../lib/api-types";

/** What the API accepts: no author without a name, no empty ORCID, no "yes" without its scope. */
export function clean(metadata: Metadata): Metadata {
  const authors = metadata.authors
    .filter((author) => author.name.trim())
    .map((author) => ({ name: author.name.trim(), orcid: author.orcid?.trim() || null }));
  const pd = metadata.personal_data;
  const personal_data = pd?.answer === "yes" && !pd.consent_scope.trim() ? null : pd;
  return { ...metadata, authors, personal_data };
}

/** The API refuses a coverage that ends before it starts; ISO dates compare as text. */
export function dateProblem(metadata: Metadata): string | undefined {
  const { start_date: start, end_date: end } = metadata;
  return start && end && start > end ? "The end date must be on or after the start date." : undefined;
}
