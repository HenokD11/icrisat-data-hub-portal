import { Link } from "react-router";
import type { Copies, TableOut } from "../lib/api-types";
import { sizeLabel } from "../lib/upload-rules";
import { QualityReport } from "./quality";

export type Row = {
  name: string;
  size: number;
  phase: "sending" | "profiling" | "ready" | "refused";
  sent: number;
  problem?: string;
  copies?: Copies;
};

type RowProps = { row: Row; tables?: TableOut[]; datasetId: string };

function tableSummary(table: TableOut): string {
  const rows = `${table.rows.toLocaleString("en")} rows · ${String(table.columns.length)} columns`;
  const sampled = table.profiled_rows < table.rows ? `, profiled on the first ${table.profiled_rows.toLocaleString("en")} rows` : "";
  return `${table.name}: ${rows}${sampled}`;
}

/** "This file, or a table in it, is already in: …" (docs/PORTAL.md, "The API"). */
function CopiesNote({ copies }: { copies?: Copies }) {
  if (!copies || (!copies.datasets.length && !copies.elsewhere)) return null;
  const titles = copies.datasets.map((copy) => copy.title ?? "an untitled dataset").join("; ");
  return (
    <p>
      {titles ? `This file, or a table in it, is already in: ${titles}.` : "This file, or a table in it, is already in the hub."}
    </p>
  );
}

function Status({ row, tables, datasetId }: RowProps) {
  if (row.phase === "sending")
    return (
      <p>
        <progress value={row.sent} max={1} aria-label={`Uploading ${row.name}`} /> Uploading… {Math.round(row.sent * 100)}%
      </p>
    );
  if (row.phase === "profiling") return <p>Profiling your file…</p>;
  if (row.phase === "refused") return <p className="field-error">{row.problem}</p>;
  return <Ready row={row} tables={tables} datasetId={datasetId} />;
}

function Ready({ row, tables, datasetId }: RowProps) {
  if (!tables?.length) return null;
  return (
    <>
      <ul className="tables">
        {tables.map((table) => (
          <li key={table.name}>{tableSummary(table)}</li>
        ))}
      </ul>
      <QualityReport datasetId={datasetId} file={row.name} ask={<Link to="?step=3">Answer the personal data question</Link>} />
    </>
  );
}

// An uploaded file takes its data dictionary with it, so removing one asks first; a refused one just goes.
const confirmed = (row: Row) => row.phase !== "ready" || window.confirm(`Remove ${row.name} and its data dictionary from this draft?`);

export function FileRow({ row, tables, datasetId, onRemove }: RowProps & { onRemove: (row: Row) => void }) {
  const busy = row.phase === "sending" || row.phase === "profiling";
  return (
    <li className="file-row">
      <p className="file-name">
        <span className="data">{row.name}</span> <span className="muted">{sizeLabel(row.size)}</span>
      </p>
      <Status row={row} tables={tables} datasetId={datasetId} />
      <CopiesNote copies={row.copies} />
      {busy ? null : (
        <button type="button" className="link-button danger" onClick={() => { if (confirmed(row)) onRemove(row); }}>
          {row.phase === "refused" ? "Dismiss" : "Remove"}
          <span className="visually-hidden"> {row.name}</span>
        </button>
      )}
    </li>
  );
}
