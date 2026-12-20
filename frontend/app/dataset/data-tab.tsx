import { Link } from "react-router";
import type { Column, FileDetail, QueryOut, TableOut } from "../lib/api-types";
import type { Picked, Shelf } from "../server/api/dataset.server";
import { ScrollBox } from "./scroll-box";
import { Denied, NoTables } from "./shelf-notes";
import { type Dataset, TYPE, day, filePath } from "./words";

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

type Stats = NonNullable<Column["stats"]>;
type Of<K> = Extract<Stats, { kind: K }>;

const SAY = {
  number: (s: Of<"number">) => `From ${NUMBER.format(s.min)} to ${NUMBER.format(s.max)}, median ${NUMBER.format(s.quartiles[1] ?? s.mean)}`,
  date: (s: Of<"date">) => `From ${day(s.min)} to ${day(s.max)}`,
  text: (s: Of<"text">) => `Most common: ${s.top.slice(0, 3).map(([value, count]) => `${value} (${NUMBER.format(count)})`).join(", ")}`,
};

/** "All 120" when no cell is empty, otherwise "1 of 120": the gaps are what a reader looks for. */
function filled(column: Column): string {
  const total = column.count + column.empty;
  return column.empty ? `${NUMBER.format(column.count)} of ${NUMBER.format(total)}` : `All ${NUMBER.format(total)}`;
}

function values(stats: Column["stats"]): string {
  if (!stats) return "";
  return (SAY[stats.kind] as (s: Stats) => string)(stats);
}

function Statistics({ table }: { table: TableOut }) {
  return (
    <ScrollBox label={`Column statistics for ${table.name}`}>
      <table className="stats">
        <caption>Column statistics</caption>
        <thead>
          <tr>
            <th scope="col">Column</th>
            <th scope="col">Type</th>
            <th scope="col" className="num">
              Filled in
            </th>
            <th scope="col" className="num">
              Distinct
            </th>
            <th scope="col">Values</th>
          </tr>
        </thead>
        <tbody>
          {table.columns.map((column) => (
            <tr key={column.name}>
              <th scope="row">
                <code className="data">{column.name}</code>
              </th>
              <td className="type">{TYPE[column.type]}</td>
              <td className={column.empty ? "num gaps" : "num"}>{filled(column)}</td>
              <td className="num">{NUMBER.format(column.distinct)}</td>
              <td>{values(column.stats)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}

const NUMERIC = new Set(["integer", "number"]);

function Preview({ table, preview }: { table: TableOut; preview: QueryOut }) {
  const numeric = preview.columns.map((name) => NUMERIC.has(table.columns.find((column) => column.name === name)?.type ?? ""));
  return (
    <ScrollBox label={`First rows of ${table.name}`}>
      <table className="preview">
        <caption>
          First {NUMBER.format(preview.rows.length)} rows{preview.truncated ? `, of ${NUMBER.format(table.rows)}` : ""}
        </caption>
        <thead>
          <tr>
            {preview.columns.map((name, at) => (
              <th scope="col" key={name} className={numeric[at] ? "num" : undefined}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, at) => (
                <td key={at} className={numeric[at] ? "num" : undefined}>
                  {cell === null ? "" : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}

function Picker({ files, picked }: { files: FileDetail[]; picked: Picked }) {
  const all = files.flatMap((file) => file.tables.map((table, index) => ({ file: file.name, index, label: file.tables.length > 1 ? `${file.name} · ${table.name}` : file.name })));
  if (all.length < 2) return null;
  return (
    <nav className="picker" aria-label="Tables">
      <ul>
        {all.map(({ file, index, label }) => (
          <li key={label}>
            <Link to={`?tab=data&file=${encodeURIComponent(file)}&table=${String(index)}`} aria-current={file === picked.file && index === picked.table ? "page" : undefined} preventScrollReset>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

type Props = { dataset: Dataset; shelf: Shelf };

function Table({ dataset, table, picked }: { dataset: Dataset; table: TableOut; picked: Picked }) {
  const parquet = `/api/v1${filePath(dataset, picked.file, `/tables/${String(picked.table)}/parquet`)}`;
  return (
    <>
      <h3>{table.name}</h3>
      <p>
        {NUMBER.format(table.rows)} rows · {NUMBER.format(table.columns.length)} columns
        {table.profiled_rows < table.rows ? `. Statistics from the first ${NUMBER.format(table.profiled_rows)} rows.` : null}
      </p>
      {dataset.can_download ? (
        <p>
          <a href={parquet} download>
            Download {table.name} as Parquet
          </a>{" "}
          <span className="muted">(an open format that R, Python and most data tools read)</span>
        </p>
      ) : null}
      <Statistics table={table} />
    </>
  );
}

function tableOf(files: FileDetail[], picked: Picked | null): TableOut | undefined {
  return picked ? files.find((f) => f.name === picked.file)?.tables[picked.table] : undefined;
}

/** One table at a time: its statistics and first rows, chosen with links so it works without JavaScript. */
export function DataTab({ dataset, shelf }: Props) {
  if (shelf === "denied") return <Denied />;
  const table = tableOf(shelf.files, shelf.picked);
  if (!shelf.picked || !table) return <NoTables />;
  return (
    <>
      <h2 className="visually-hidden">Data</h2>
      <Picker files={shelf.files} picked={shelf.picked} />
      <Table dataset={dataset} table={table} picked={shelf.picked} />
      {shelf.preview ? <Preview table={table} preview={shelf.preview} /> : null}
    </>
  );
}
