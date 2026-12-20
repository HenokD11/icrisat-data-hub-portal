import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { attempt } from "../components/form";
import type { DatasetOut, FileDetail } from "../lib/api-types";
import { apiGetFromBrowser, apiWrite } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import { uploadFile } from "../lib/upload-file";
import { ACCEPT, fileProblem, suggestTitle } from "../lib/upload-rules";
import type { Draft } from "./draft";
import { FileRow, type Row } from "./file-row";
import { StepLinks } from "./step-links";

const path = (id: string, name: string) => `/datasets/${id}/files/${encodeURIComponent(name)}`;

/** Step 1: files, or links to data held elsewhere. Files go up one at a time; each shows its progress, then what the hub found, or why it was refused. */
export function StepFiles({ draft }: { draft: Draft }) {
  const id = draft.dataset.id;
  const [rows, setRows] = useState<Row[]>(() =>
    draft.dataset.files.map((file) => ({ name: file.name, size: file.size, phase: "ready", sent: 1 })),
  );
  const [said, say] = useState("");

  function update(name: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.name === name ? { ...row, ...patch } : row)));
  }

  async function upload(file: File) {
    const progress = (sent: number) => {
      update(file.name, { sent, phase: sent < 1 ? "sending" : "profiling" });
      if (sent === 1) say(`Profiling your file ${file.name}`);
    };
    try {
      const uploaded = await uploadFile(id, file, progress);
      draft.setDataset(uploaded);
      draft.suggestTitle(suggestTitle(file.name));
      const detail = await apiGetFromBrowser<FileDetail>(path(id, file.name));
      draft.dictionary.setTables(file.name, detail.tables);
      update(file.name, { phase: "ready", copies: uploaded.copies });
      say(`${file.name} is ready`);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      update(file.name, { phase: "refused", problem: message(error) });
      say(`${file.name} was refused: ${message(error)}`);
    }
  }

  async function add(files: File[]) {
    const fresh = files.map((file): Row => {
      const problem = fileProblem(file) ?? undefined;
      return { name: file.name, size: file.size, phase: problem ? "refused" : "sending", sent: 0, problem };
    });
    setRows((current) => [...current.filter((row) => !files.some((f) => f.name === row.name)), ...fresh]);
    for (const file of files.filter((f) => !fileProblem(f))) await upload(file); // one at a time, like the API's lock
  }

  async function remove(row: Row) {
    const problem =
      row.phase === "ready"
        ? await attempt(async () => {
            await apiWrite("DELETE", `/datasets/${id}/draft/files/${encodeURIComponent(row.name)}`);
            draft.setDataset(await apiGetFromBrowser<DatasetOut>(`/datasets/${id}`));
            draft.dictionary.setTables(row.name);
          })
        : undefined;
    if (problem) {
      update(row.name, { problem });
      return;
    }
    setRows((current) => current.filter((r) => r.name !== row.name));
    say(`${row.name} removed`);
  }

  function chosen(event: ChangeEvent<HTMLInputElement>) {
    void add(Array.from(event.target.files ?? []));
    event.target.value = ""; // the same file can be chosen again after a refusal
  }

  // Dragging is a shortcut for mouse users; the file input is the way in for everyone (WCAG 2.5.7).
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = zone.current;
    const over = (event: DragEvent) => {
      event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      void add(Array.from(event.dataTransfer?.files ?? []));
    };
    element?.addEventListener("dragover", over);
    element?.addEventListener("drop", drop);
    return () => {
      element?.removeEventListener("dragover", over);
      element?.removeEventListener("drop", drop);
    };
  });

  return (
    <section aria-labelledby="files-h">
      <h2 id="files-h">1. Files or links</h2>
      <div className="drop-zone" ref={zone}>
        <label htmlFor="files">Choose files</label>
        <p className="hint" id="files-hint">
          CSV, Excel or Word, up to 200 MB each. You can also drag files here. The hub reads each file and fills in its data dictionary.
        </p>
        <input id="files" type="file" multiple accept={ACCEPT} aria-describedby="files-hint" onChange={chosen} />
      </div>
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
      {rows.length ? (
        <ul className="file-list" aria-label="Files in this draft">
          {rows.map((row) => (
            <FileRow key={row.name} row={row} tables={draft.dictionary.tables[row.name]} datasetId={id} onRemove={(r) => void remove(r)} />
          ))}
        </ul>
      ) : null}
      <StepLinks draft={draft} say={say} />
    </section>
  );
}
