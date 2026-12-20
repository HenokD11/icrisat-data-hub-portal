/** Each file's tables, with the owner's edits to their data dictionary kept until Save draft. */
import { useRef, useState } from "react";
import type { SchemaField, TableOut } from "../lib/api-types";
import { apiWrite } from "../lib/browser-api";

export type Tables = Record<string, TableOut[]>;
export type FieldEdit = Partial<Pick<SchemaField, "title" | "unit" | "standard_name" | "description" | "rdfType">>;

const key = (file: string, table: number) => JSON.stringify([file, table]);

export function useDictionary(initial: Tables) {
  const [tables, setAll] = useState(initial);
  const edited = useRef(new Set<string>());
  const [dirty, setDirty] = useState(false);
  const latest = useRef(tables);
  latest.current = tables;

  /** A file's tables as the hub profiled them; a removed file passes none. */
  function setTables(file: string, fresh?: TableOut[]) {
    setAll((all) => Object.fromEntries(Object.entries({ ...all, [file]: fresh }).filter(([, t]) => t)) as Tables);
    for (const k of edited.current) if ((JSON.parse(k) as [string, number])[0] === file) edited.current.delete(k);
  }

  function edit(file: string, table: number, field: number, patch: FieldEdit) {
    setAll((all) => ({
      ...all,
      [file]: (all[file] ?? []).map((t, i) =>
        i !== table ? t : { ...t, table_schema: { fields: t.table_schema.fields.map((f, j) => (j === field ? { ...f, ...patch } : f)) } },
      ),
    }));
    edited.current.add(key(file, table));
    setDirty(true);
  }

  /** PUT each edited table's schema; one that fails stays edited and throws, so Save draft can say why. */
  async function save(datasetId: string) {
    for (const k of [...edited.current]) {
      const [file, table] = JSON.parse(k) as [string, number];
      const schema = latest.current[file]?.[table]?.table_schema;
      if (schema) await apiWrite("PUT", `/datasets/${datasetId}/draft/files/${encodeURIComponent(file)}/tables/${String(table)}/schema`, schema);
      edited.current.delete(k);
    }
    setDirty(false);
  }

  return { tables, setTables, edit, dirty, save };
}

export type Dictionary = ReturnType<typeof useDictionary>;
