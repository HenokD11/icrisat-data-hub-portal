import type { SchemaField, TableOut } from "../lib/api-types";
import { safeHref } from "../lib/safe";
import type { Shelf } from "../server/api/dataset.server";
import { ScrollBox } from "./scroll-box";
import { Denied, NoTables } from "./shelf-notes";
import { TYPE } from "./words";

type Part = "title" | "unit" | "description" | "standard_name" | "rdfType";
const PARTS: [Part, string][] = [
  ["title", "Title"],
  ["unit", "Unit"],
  ["description", "Description"],
  ["standard_name", "Standard name"],
  ["rdfType", "Term"],
];

function Cell({ field, part }: { field: SchemaField; part: Part }) {
  const value = field[part];
  const href = part === "rdfType" ? safeHref(value) : undefined;
  if (href) return <a href={href}>{value}</a>;
  return <>{value}</>;
}

/** A table's columns and what they mean; parts nobody filled in are left out (principle 8). */
function Dictionary({ file, table }: { file: string; table: TableOut }) {
  const fields = table.table_schema.fields;
  const parts = PARTS.filter(([part]) => fields.some((field) => field[part]));
  return (
    <ScrollBox label={`Dictionary of ${table.name}`}>
      <table>
        <caption>{file === table.name ? table.name : `${file} · ${table.name}`}</caption>
        <thead>
          <tr>
            <th scope="col">Column</th>
            <th scope="col">Type</th>
            {parts.map(([part, label]) => (
              <th scope="col" key={part}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field.name}>
              <th scope="row">
                <code className="data">{field.name}</code>
              </th>
              <td>{TYPE[field.type]}</td>
              {parts.map(([part]) => (
                <td key={part}>
                  <Cell field={field} part={part} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}

export function DictionaryTab({ shelf }: { shelf: Shelf }) {
  if (shelf === "denied") return <Denied />;
  const tables = shelf.files.flatMap((file) => file.tables.map((table) => ({ file: file.name.replace(/\.[^.]+$/, ""), table })));
  if (!tables.length) return <NoTables />;
  return (
    <>
      <h2 className="visually-hidden">Dictionary</h2>
      {tables.map(({ file, table }) => (
        <Dictionary key={`${file}/${table.name}`} file={file} table={table} />
      ))}
    </>
  );
}
