/** The draft being edited: metadata in memory (kept across steps), saved as the whole document. */
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import type { DatasetOut, Me, Metadata } from "../lib/api-types";
import { apiWrite } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import { clean, dateProblem } from "./clean.ts";
import { type Tables, useDictionary } from "./dictionary-state.ts";

/** The browser asks before a reload or close would lose unsaved changes. */
function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
}

export function useDraft(initial: DatasetOut, me: Pick<Me, "name" | "email">, tables: Tables) {
  const [dataset, setDataset] = useState(initial);
  const [metadata, setMetadata] = useState<Metadata>({
    ...initial.metadata,
    contact: initial.metadata.contact ?? { name: me.name, email: me.email },
  });
  const [edited, setDirty] = useState(false);
  const dictionary = useDictionary(tables);
  const dirty = edited || dictionary.dirty;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();
  const latest = useRef(metadata);
  latest.current = metadata;
  useLeaveWarning(dirty);

  function set(patch: Partial<Metadata>) {
    setMetadata((current) => ({ ...current, ...patch }));
    setDirty(true);
  }

  /** A title from the first file's name, only while the title is still empty. */
  function suggestTitle(title: string) {
    if (!latest.current.title) set({ title });
  }

  async function save(): Promise<DatasetOut | null> {
    const wrongDates = dateProblem(latest.current);
    setProblem(wrongDates);
    if (wrongDates) return null;
    setSaving(true);
    try {
      const saved = (await apiWrite("PUT", `/datasets/${dataset.id}/draft`, clean(latest.current))) as DatasetOut;
      await dictionary.save(dataset.id);
      setDataset(saved);
      setDirty(false);
      return saved;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(message(error));
      return null;
    } finally {
      setSaving(false);
    }
  }

  return { dataset, setDataset, dictionary, metadata, set, suggestTitle, dirty, saving, problem, setProblem, save };
}

export type Draft = ReturnType<typeof useDraft>;

type TextKey =
  | "title" | "description" | "issue_date" | "type" | "category_id" | "licence" | "access_conditions"
  | "start_date" | "end_date" | "collection" | "limitations" | "biases" | "intended_uses";
type Input = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** value and onChange for a text field of the metadata; an emptied field is null, as the API expects. */
export function bind(draft: Draft, key: TextKey) {
  return {
    value: draft.metadata[key] ?? "",
    onChange: (event: ChangeEvent<Input>) => {
      draft.set({ [key]: event.target.value || null });
    },
  };
}
