import type { ReactNode } from "react";
import { Link } from "react-router";
import type { CategoryOut } from "../lib/api-types";
import { ACCESS, day } from "../dataset/words";
import type { Draft } from "./draft";
import { MISSING, grouped } from "./missing";
import { STEPS } from "./step-nav";

const EMPTY = <span className="value-missing">Missing</span>;
const SHORT = 160;

/** The description's opening, cut at a word, so the row stays one glance long. */
function opening(text: string | null | undefined): string {
  if (!text || text.length <= SHORT) return text ?? "";
  return `${text.slice(0, text.lastIndexOf(" ", SHORT))}…`;
}

function Row({ term, step, children }: { term: string; step: number; children: ReactNode }) {
  return (
    <div className="check-row">
      <dt>{term}</dt>
      <dd>{children || EMPTY}</dd>
      <dd className="check-change">
        <Link to={`?step=${String(step)}`}>
          Change<span className="visually-hidden"> {term.toLowerCase()}</span>
        </Link>
      </dd>
    </div>
  );
}

function personal(draft: Draft): string {
  const answer = draft.metadata.personal_data?.answer;
  if (!answer) return "";
  return answer === "no" ? "No personal data" : "May contain personal data";
}

/** What will be sent, each line with the step that changes it: the check page of a long form. */
function Summary({ draft, categories }: { draft: Draft; categories: CategoryOut[] }) {
  const m = draft.metadata;
  const { files, links } = draft.dataset;
  const level = m.access_level;
  return (
    <dl className="check-list">
      <Row term="Files and links" step={1}>{[...files.map((f) => f.name), ...links.map((l) => l.name)].join(", ")}</Row>
      <Row term="Title" step={2}>{m.title}</Row>
      <Row term="Description" step={2}>{opening(m.description)}</Row>
      <Row term="Type" step={2}>{m.type}</Row>
      <Row term="Authors" step={2}>{m.authors.map((a) => a.name).filter(Boolean).join("; ")}</Row>
      <Row term="Issue date" step={2}>{m.issue_date ? day(m.issue_date) : ""}</Row>
      <Row term="Category" step={2}>{categories.find((c) => c.id === m.category_id)?.name}</Row>
      <Row term="Contact" step={2}>{m.contact ? `${m.contact.name} (${m.contact.email})` : ""}</Row>
      <Row term="Personal data" step={3}>{personal(draft)}</Row>
      <Row term="Who can get the data" step={3}>{level ? ACCESS[level].word : ""}</Row>
      <Row term="Licence" step={3}>{m.licence}</Row>
    </dl>
  );
}

/** One warm box: what is still needed, under the step that fills it in. */
function Missing({ missing }: { missing: string[] }) {
  return (
    <section className="check-missing" aria-labelledby="missing-h">
      <h3 id="missing-h">Before you can submit, fill in {missing.length === 1 ? "1 thing" : `${String(missing.length)} things`}</h3>
      {grouped(missing).map(([step, fields]) => (
        <div key={step}>
          <h4>Step {step}: {STEPS[step - 1]}</h4>
          <ul className="missing">
            {fields.map((field) => (
              <li key={field}>
                <Link to={`?step=${String(step)}#${field}`}>{MISSING[field]?.label ?? field}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Verdict({ draft }: { draft: Draft }) {
  const missing = draft.dataset.missing;
  if (draft.dirty || draft.saving) return <p role="status">Saving your changes, then checking…</p>;
  if (missing.length) return <Missing missing={missing} />;
  return <p className="form-success">Everything required is filled in. When you submit, a curator for your category reviews it; nothing is published before that.</p>;
}

/** Step 4: what is still missing (Submit is refused until it is empty), then everything that will be sent. */
export function StepCheck({ draft, categories }: { draft: Draft; categories: CategoryOut[] }) {
  return (
    <section aria-labelledby="check-h">
      <h2 id="check-h">4. Check and submit</h2>
      <Verdict draft={draft} />
      <h3 className="form-section">What you are sending</h3>
      <Summary draft={draft} categories={categories} />
    </section>
  );
}
