import { Link } from "react-router";
import { Field } from "../components/form";
import { TextAreaField } from "../components/fields";
import type { SchemaField } from "../lib/api-types";
import type { Dictionary, FieldEdit } from "./dictionary-state";
import { StandardName } from "./standard-name";

const TYPE: Record<SchemaField["type"], string> = { integer: "whole numbers", number: "numbers", date: "dates", string: "text" };

type Props = { id: string; field: SchemaField; onEdit: (patch: FieldEdit) => void };

/** One column: its name and type come from the data; the rest says what it means. Emptied is null. */
function Column({ id, field, onEdit }: Props) {
  const text = (key: keyof FieldEdit) => ({
    value: field[key] ?? "",
    onChange: (event: { target: { value: string } }) => { onEdit({ [key]: event.target.value || null }); },
  });
  return (
    <fieldset className="column-card">
      <legend>
        <span className="data">{field.name}</span> <span className="muted">· {TYPE[field.type]}</span>
      </legend>
      <Field name={`${id}-title`} label="Title" maxLength={300} {...text("title")} />
      <Field name={`${id}-unit`} label="Unit" maxLength={300} {...text("unit")} />
      <StandardName field={field} onEdit={onEdit} />
      <TextAreaField name={`${id}-description`} label="Description" rows={3} maxLength={10000} {...text("description")} />
      <Field name={`${id}-term`} label="Term address" type="url" {...text("rdfType")} />
    </fieldset>
  );
}

/** Each table's columns, to describe; saved with Save draft. */
export function DataDictionary({ dictionary }: { dictionary: Dictionary }) {
  const files = Object.entries(dictionary.tables).filter(([, tables]) => tables.length);
  return (
    <section aria-labelledby="dictionary-h" className="dictionary">
      <h3 id="dictionary-h">Data dictionary</h3>
      {files.length ? (
        <p className="hint">The hub filled this in from your files. Give each column a readable title, its unit (such as kg/ha or days) and a description, so others can reuse the data. The standard name is filled in where the hub recognised the column; search terminag for the others. A term address is the web address of a matching term, such as an AGROVOC concept; leave it empty if you don't know one.</p>
      ) : (
        <p className="muted">Add a file in <Link to="?step=1">step 1</Link> and its columns appear here.</p>
      )}
      {files.flatMap(([file, tables], f) =>
        tables.map((table, t) => (
          <details key={`${file}-${table.name}`}>
            <summary>
              <span className="data">{file}</span> · {table.name} · {table.table_schema.fields.length} columns
            </summary>
            {table.table_schema.fields.map((field, c) => (
              <Column key={field.name} id={`col-${String(f)}-${String(t)}-${String(c)}`} field={field} onEdit={(patch) => { dictionary.edit(file, t, c, patch); }} />
            ))}
          </details>
        )),
      )}
    </section>
  );
}
