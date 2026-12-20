import { Field } from "../components/form";
import { TextAreaField } from "../components/fields";
import { PickMany } from "../components/pick-many";
import { COUNTRIES, LANGUAGES } from "../lib/places";
import { dateProblem } from "./clean";
import { PickSubjects } from "./pick-subjects";
import { type Draft, bind } from "./draft";

/** Optional details that help others find and judge the data; none of them is needed to submit. */
export function MoreAbout({ draft }: { draft: Draft }) {
  const { metadata: m, set } = draft;
  const place = m.place?.kind === "area" ? m.place.name : "";
  return (
    <details className="more-about">
      <summary>More about the data (optional)</summary>
      <fieldset id="coverage" className="field">
        <legend>When the data covers</legend>
        <Field name="start_date" label="From" type="date" {...bind(draft, "start_date")} />
        <Field name="end_date" label="To" type="date" error={dateProblem(m)} {...bind(draft, "end_date")} />
      </fieldset>
      <Field
        name="place"
        label="Place"
        hint={m.place?.kind === "bbox" ? "A map box was set for this dataset; a place name here replaces it." : "For example Kano State, Nigeria."}
        maxLength={100}
        value={place}
        onChange={(e) => { set({ place: e.target.value.trim() ? { kind: "area", name: e.target.value } : null }); }}
      />
      <PickMany label="Countries" hint="Type to find a country." choices={COUNTRIES} value={m.countries} onChange={(countries) => { set({ countries }); }} />
      <PickMany
        label="Languages"
        hint="Languages used in the data. Type to find one, or type its 3-letter ISO 639-3 code."
        choices={LANGUAGES}
        custom={/^[a-z]{3}$/}
        value={m.languages}
        onChange={(languages) => { set({ languages }); }}
      />
      <PickSubjects value={m.subjects} onChange={(subjects) => { set({ subjects }); }} />
      <TextAreaField name="collection" label="How the data was collected" rows={4} {...bind(draft, "collection")} />
      <TextAreaField name="limitations" label="Limitations" hint="What the data can't tell you." rows={4} {...bind(draft, "limitations")} />
      <TextAreaField name="biases" label="Known biases" rows={4} {...bind(draft, "biases")} />
      <TextAreaField name="intended_uses" label="Intended uses" rows={4} {...bind(draft, "intended_uses")} />
    </details>
  );
}
