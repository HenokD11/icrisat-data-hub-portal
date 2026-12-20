import type { Person } from "../lib/api-types";
import { Field } from "../components/form";

/** Authors in citation order; at least one row is always shown, so there is somewhere to type. */
export function Authors({ authors, onChange }: { authors: Person[]; onChange: (authors: Person[]) => void }) {
  const rows = authors.length ? authors : [{ name: "", orcid: null }];
  const change = (index: number, patch: Partial<Person>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  return (
    <fieldset id="authors" className="field">
      <legend>Authors</legend>
      <p className="hint">In the order they should appear in the citation. ORCID is optional.</p>
      {rows.map((author, index) => (
        <div className="author" key={index}>
          <Field
            name={`author-${String(index)}-name`}
            label={`Author ${String(index + 1)}: name`}
            autoComplete="off"
            value={author.name}
            onChange={(event) => { change(index, { name: event.target.value }); }}
          />
          <Field
            name={`author-${String(index)}-orcid`}
            label="ORCID iD (optional)"
            hint="Like 0000-0002-1825-0097"
            inputMode="numeric"
            value={author.orcid ?? ""}
            onChange={(event) => { change(index, { orcid: event.target.value }); }}
          />
          {rows.length > 1 ? (
            <button type="button" className="link-button" onClick={() => { onChange(rows.filter((_, i) => i !== index)); }}>
              Remove author {index + 1}
            </button>
          ) : null}
        </div>
      ))}
      <button type="button" className="secondary" onClick={() => { onChange([...rows, { name: "", orcid: null }]); }}>
        Add another author
      </button>
    </fieldset>
  );
}
