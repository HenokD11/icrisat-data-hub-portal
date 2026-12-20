import type { MouseEvent } from "react";
import { useNavigate } from "react-router";
import { apiPost } from "../lib/browser-api";
import { attempt } from "../components/form";
import type { Draft } from "./draft";

function state(draft: Draft): string {
  if (draft.saving) return "Saving…";
  if (draft.problem) return draft.problem;
  if (draft.dirty) return "Unsaved changes";
  const left = draft.dataset.missing.length;
  return left ? `All changes saved · ${String(left)} to fill in before you can submit` : "All changes saved";
}

/** Opens the dataset page as it will look, from the saved draft (the API shows its owner the newest version). */
function Preview({ draft }: { draft: Draft }) {
  const href = `/datasets/${draft.dataset.id}`;
  async function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!draft.dirty) return; // the link opens the saved draft as it is
    event.preventDefault();
    if (await draft.save()) window.open(href, "_blank", "noopener");
  }
  return (
    <a href={href} target="_blank" rel="noopener" className="secondary" onClick={(event) => void open(event)}>
      Preview<span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}

/** Save draft, Preview and Submit, always in the same place at the bottom of the screen (docs/PORTAL.md, screen 4).
 * Submit is the main button only on step 4; before that the main button is Next, at the end of the step. */
export function ActionBar({ draft, step }: { draft: Draft; step: number }) {
  const navigate = useNavigate();
  async function submit() {
    const saved = draft.dirty ? await draft.save() : draft.dataset;
    if (!saved) return;
    if (saved.missing.length) {
      void navigate("?step=4");
      return;
    }
    const problem = await attempt(() => apiPost(`/datasets/${saved.id}/status`, { action: "submit" }));
    if (problem) draft.setProblem(problem);
    else void navigate(`/workspace/datasets/${saved.id}/submitted`);
  }
  return (
    <div className="action-bar" role="region" aria-label="Save and submit">
      <p className={draft.problem ? "form-error" : "muted"} role={draft.problem ? "alert" : "status"}>
        {state(draft)}
      </p>
      <button type="button" className="secondary" disabled={draft.saving || !draft.dirty} onClick={() => void draft.save()}>
        Save<span className="phone-hide"> draft</span>
      </button>
      <Preview draft={draft} />
      <button type="button" className={step === 4 ? "primary" : "secondary"} disabled={draft.saving} onClick={() => void submit()}>
        Submit<span className="phone-hide"> for review</span>
      </button>
    </div>
  );
}
