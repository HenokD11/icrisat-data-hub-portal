import type { ReactNode } from "react";
import { Link } from "react-router";
import { day, type Dataset } from "../dataset/words";
import { byStep } from "./missing";

export const STEPS = ["Files or links", "Describe", "Access and personal data", "Check and submit"];

const at = (step: number) => `?step=${String(step)}`;

type State = { text: string; look: "todo" | "done" } | undefined;

/** Steps 1-3 say how much they still need; step 4 only checks, so it says nothing. */
function stateOf(count: number | undefined): State {
  if (count === undefined) return undefined;
  return count ? { text: `${String(count)} to fill in`, look: "todo" } : { text: "Complete", look: "done" };
}

function Step({ name, number, current, state }: { name: string; number: number; current: boolean; state: State }) {
  return (
    <li className={state?.look}>
      <Link to={at(number)} aria-current={current ? "step" : undefined}>
        <span className="step-number" aria-hidden="true">{number}</span>
        <span className="step-name">
          {name}
          {state ? <span className="step-state" aria-hidden="true">{state.text}</span> : null}
        </span>
      </Link>
      {state ? <span className="visually-hidden">{state.text}</span> : null}
    </li>
  );
}

/** The four steps as numbered circles, each of steps 1-3 saying what it still needs. On phones only the circles
 * show, warm while a step needs something; each link keeps its full name. */
export function StepBar({ step, missing }: { step: number; missing: string[] }) {
  const counts = byStep(missing);
  return (
    <nav aria-label="Steps">
      <ol className="steps">
        {STEPS.map((name, index) => (
          <Step key={name} name={name} number={index + 1} current={step === index + 1} state={stateOf(counts[index])} />
        ))}
      </ol>
    </nav>
  );
}

/** Back and Next at the end of each step, so a long step needs no scrolling back to the bar. */
export function StepNav({ step }: { step: number }) {
  const next = STEPS[step];
  return (
    <nav className="step-nav" aria-label="Back and next">
      {step > 1 ? (
        <Link to={at(step - 1)} className="secondary">
          Back
        </Link>
      ) : <span />}
      {next ? (
        <Link to={at(step + 1)} className="primary">
          Next: {next}
        </Link>
      ) : null}
    </nav>
  );
}

/** A returned dataset: what the curator asked for, above every step, until it is sent again. Its link goes to
 * Messages, unless the page gives another (Messages itself links to the editor). */
export function CuratorNote({ dataset, children }: { dataset: Dataset; children?: ReactNode }) {
  if (dataset.status !== "returned" || !dataset.status_reason) return null;
  return (
    <section className="curator-note" aria-labelledby="curator-note-h">
      <h2 id="curator-note-h">A curator asked for changes{dataset.status_at ? ` on ${day(dataset.status_at)}` : ""}</h2>
      <p>
        <q>{dataset.status_reason}</q>
      </p>
      <p>{children ?? <Link to={`/workspace/datasets/${dataset.id}/messages`}>Read or reply in Messages</Link>}</p>
    </section>
  );
}
