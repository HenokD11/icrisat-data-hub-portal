import { type InputHTMLAttributes, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Form, useNavigation } from "react-router";
import { ApiError, message } from "../lib/errors";

export type FieldErrors = Record<string, string>;
type FormResult = { fields: FieldErrors; message?: string } | undefined;

/** A form field's text; a missing field or a file is "". */
export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** The messages of the checks that failed, by field; a later check on the same field wins. */
export function failed(checks: [field: string, message: string, bad: boolean][]): FieldErrors {
  return Object.fromEntries(checks.filter(([, , bad]) => bad).map(([field, text]) => [field, text]));
}

/** Run an API call; an API error becomes its plain sentence, anything else is a bug and throws. */
export async function attempt(call: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await call();
    return undefined;
  } catch (error) {
    if (error instanceof ApiError) return message(error);
    throw error;
  }
}

/** True once React runs in the browser; forms that post from the browser stay disabled until then. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
  }, []);
  return hydrated;
}

/** Form-level error: red sentence, no box. Field errors stay on the field. */
export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <p className="form-error" role="alert">
      {children}
    </p>
  );
}

/** Form-level success: green sentence, no box. */
export function FormStatus({ children }: { children: ReactNode }) {
  return (
    <p className="form-success" role="status">
      {children}
    </p>
  );
}

/**
 * Errors at the top, each linking to its field, with the form-level message first.
 * For long forms, where errors can sit out of sight; it takes focus when it appears.
 */
export function ErrorSummary({ result }: { result: FormResult }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), [result]);
  if (!result) return null;
  return (
    <div className="error-summary" role="alert" tabIndex={-1} ref={box} aria-labelledby="error-summary-h">
      <h2 id="error-summary-h">There is a problem</h2>
      <ul>
        {result.message ? <li>{result.message}</li> : null}
        {Object.entries(result.fields).map(([name, text]) => (
          <li key={name}>
            <a href={`#${name}`}>{text}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The first input, select or textarea of the field called `name` inside `scope` (a radio group's id is its fieldset). */
function control(scope: HTMLElement | null, name: string): HTMLElement | null {
  if (!name) return null;
  const id = `#${CSS.escape(name)}`;
  // Document order puts the field itself before anything inside it.
  return scope?.querySelector<HTMLElement>(`${id}:is(input, select, textarea), ${id} :is(input, select, textarea)`) ?? null;
}

/**
 * After a failed submit on a short form: focus the problem that has no field, or else the first field with an error,
 * whose label and error are then read out together.
 */
function useFocusProblem(result: FormResult) {
  const box = useRef<HTMLParagraphElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (result) (result.message ? box.current : control(fields.current, Object.keys(result.fields)[0] ?? ""))?.focus();
  }, [result]);
  return { box, fields };
}

/** A problem with no field (wrong password, hub unreachable); field errors show only on their fields. */
function FormProblem({ text, box }: { text?: string; box: RefObject<HTMLParagraphElement | null> }) {
  return text ? (
    <p className="form-problem" role="alert" tabIndex={-1} ref={box}>
      {text}
    </p>
  ) : null;
}

type BrowserFormProps = {
  result: FormResult;
  legend: string;
  submit: [idle: string, working: string];
  needs: string;
  children: (fields: FieldErrors) => ReactNode;
  /** A secondary button, for row actions and alternatives: one primary action per page. "menu": an item in an ActionMenu. */
  quiet?: boolean | "menu";
};

/** A form whose clientAction posts from the browser; without JavaScript it explains and stays disabled. */
const LOOK = { menu: "menu-item icon-version", quiet: "secondary", main: "primary" };

function Submit({ busy, submit, quiet }: { busy: boolean; submit: [string, string]; quiet: BrowserFormProps["quiet"] }) {
  return (
    <button type="submit" className={LOOK[quiet === "menu" ? "menu" : quiet ? "quiet" : "main"]}>
      {busy ? submit[1] : submit[0]}
    </button>
  );
}

export function BrowserForm({ result, legend, submit, needs, children, quiet }: BrowserFormProps) {
  const hydrated = useHydrated();
  const busy = useNavigation().state === "submitting";
  const { box, fields } = useFocusProblem(result);
  return (
    <>
      <FormProblem text={result?.message} box={box} />
      <noscript>
        <p className="notice">{needs} needs JavaScript. Turn it on in your browser and reload this page.</p>
      </noscript>
      <Form method="post" noValidate>
        <fieldset disabled={!hydrated || busy} ref={fields}>
          <legend className="visually-hidden">{legend}</legend>
          {children(result?.fields ?? {})}
          <Submit busy={busy} submit={submit} quiet={quiet} />
        </fieldset>
      </Form>
    </>
  );
}

export function Note({ id, text, className }: { id: string; text?: string; className: string }) {
  return text ? (
    <p className={className} id={id}>
      {text}
    </p>
  ) : null;
}

export function describedBy(name: string, hint?: string, error?: string): string | undefined {
  const ids = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  name: string;
  label: string;
  hint?: string;
  error?: string;
};

/** A labelled input; its hint and error are read out with it. */
export function Field({ name, label, hint, error, ...input }: FieldProps) {
  return (
    <div className={error ? "field has-error" : "field"}>
      <label htmlFor={name}>{label}</label>
      <Note id={`${name}-hint`} text={hint} className="hint" />
      <Note id={`${name}-error`} text={error} className="field-error" />
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, hint, error)}
        {...input}
      />
    </div>
  );
}
