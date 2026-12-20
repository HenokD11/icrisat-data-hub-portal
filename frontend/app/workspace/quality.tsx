import { type ReactNode, useEffect, useState } from "react";
import type { Quality, TableQuality } from "../lib/api-types";
import { apiGetFromBrowser } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import { said } from "./findings";

type Report = { quality?: Quality; problem?: string; busy?: boolean };

function TableFindings({ table, ask }: { table: TableQuality; ask: ReactNode }) {
  if (!table.findings.length) return <p className="muted">Nothing to check in {table.name}.</p>;
  const lines = table.findings.map(said);
  return (
    <div className="findings">
      <p className="findings-title">Things to check in {table.name}</p>
      <ul>
        {lines.map((line) => (
          <li key={line.text}>
            {line.column ? (
              <>
                <code className="data">{line.column}</code>: {line.words}
              </>
            ) : (
              line.text
            )}
            {line.examples.length ? <> (for example <span className="data">{line.examples.join(", ")}</span>)</> : null}
            {line.personal ? <> — may contain personal data, please review. {ask}</> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the hub's checks found in a file; advice only, it never stops a submission. `ask` is where the owner answers
 * the personal data question; a curator, who reads the owner's answer, gets none. */
export function QualityReport({ datasetId, file, ask }: { datasetId: string; file: string; ask?: ReactNode }) {
  const [report, setReport] = useState<Report>();
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    apiGetFromBrowser<Quality>(`/datasets/${datasetId}/files/${encodeURIComponent(file)}/quality`).then(
      (quality) => { if (current) setReport({ quality }); },
      (error: unknown) => {
        if (!(error instanceof ApiError)) throw error;
        if (current) setReport({ problem: message(error), busy: error.code === "busy" });
      },
    );
    return () => { current = false; };
  }, [datasetId, file, round]);
  if (!report) return <p className="muted">Checking the data…</p>;
  if (report.problem)
    return (
      <p className="muted">
        {report.problem}{" "}
        {report.busy ? <button type="button" className="link-button" onClick={() => { setReport(undefined); setRound(round + 1); }}>Check again</button> : null}
      </p>
    );
  return <>{report.quality?.tables.map((table) => <TableFindings key={table.name} table={table} ask={ask} />)}</>;
}
