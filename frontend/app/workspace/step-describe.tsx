import type { CategoryOut, Metadata } from "../lib/api-types";
import { Field } from "../components/form";
import { SelectField, TextAreaField } from "../components/fields";
import { Authors } from "./authors";
import { DataDictionary } from "./dictionary";
import { MoreAbout } from "./more-about";
import { type Draft, bind } from "./draft";

const TYPES: NonNullable<Metadata["type"]>[] = ["Dataset", "Database", "Map", "Image", "Software"];

const LEAST = 50; // the API's minimum for a description

/** Counts toward the description's minimum as you type, so the rule is met before Submit, not after. */
function Characters({ text }: { text: string }) {
  const count = text.trim().length;
  return (
    <p className={count >= LEAST ? "char-count enough" : "char-count"}>
      {count >= LEAST ? `${String(count)} characters` : `${String(count)} of at least ${String(LEAST)} characters`}
    </p>
  );
}

/** Step 2: what the data is, who made it, and whom to ask about it. */
export function StepDescribe({ draft, categories }: { draft: Draft; categories: CategoryOut[] }) {
  const { metadata: m, set } = draft;
  const contact = m.contact ?? { name: "", email: "" };
  return (
    <section aria-labelledby="describe-h">
      <h2 id="describe-h">2. Describe</h2>
      <h3 className="form-section">How it will be cited</h3>
      <Field name="title" label="Title" maxLength={300} {...bind(draft, "title")} />
      <TextAreaField
        name="description"
        label="Description"
        hint="At least 50 characters: what was measured, where, when and how."
        {...bind(draft, "description")}
      />
      <Characters text={m.description ?? ""} />
      <Authors authors={m.authors} onChange={(authors) => { set({ authors }); }} />
      <Field name="issue_date" label="Issue date" type="date" {...bind(draft, "issue_date")} />
      <h3 className="form-section">What kind of data</h3>
      <SelectField
        name="type"
        label="Type"
        options={TYPES.map((t) => ({ value: t, label: t }))}
        {...bind(draft, "type")}
      />
      <SelectField
        name="category_id"
        label="Category"
        hint="A curator for this category reviews the dataset."
        options={categories.map((c) => ({ value: c.id, label: c.name }))}
        {...bind(draft, "category_id")}
      />
      <h3 className="form-section">Who to ask</h3>
      <fieldset id="contact" className="field">
        <legend>Contact person</legend>
        <p className="hint">Who answers questions about this data. Filled in with your details; change it if someone else should.</p>
        <Field name="contact-name" label="Name" autoComplete="name" value={contact.name} onChange={(e) => { set({ contact: { ...contact, name: e.target.value } }); }} />
        <Field name="contact-email" label="Email" type="email" autoComplete="email" value={contact.email} onChange={(e) => { set({ contact: { ...contact, email: e.target.value } }); }} />
      </fieldset>
      <MoreAbout draft={draft} />
      <DataDictionary dictionary={draft.dictionary} />
    </section>
  );
}
