import { type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useState } from "react";
import { Note, describedBy } from "./form";

type Labelled = { name: string; label: string; hint?: string; error?: string };

function Frame({ name, label, hint, error, children, beside = false }: Labelled & { children: ReactNode; beside?: boolean }) {
  return (
    <div className={error ? "field has-error" : "field"}>
      {beside ? (
        <div className="label-row">
          <label htmlFor={name}>{label}</label>
          <Note id={`${name}-hint`} text={hint} className="hint" />
        </div>
      ) : (
        <>
          <label htmlFor={name}>{label}</label>
          <Note id={`${name}-hint`} text={hint} className="hint" />
        </>
      )}
      <Note id={`${name}-error`} text={error} className="field-error" />
      {children}
    </div>
  );
}

function aria(name: string, hint?: string, error?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(name, hint, error) };
}

export function TextAreaField({ name, label, hint, error, ...area }: Labelled & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Frame name={name} label={label} hint={hint} error={error}>
      <textarea id={name} name={name} rows={6} {...aria(name, hint, error)} {...area} />
    </Frame>
  );
}

type Option = { value: string; label: string };

export function SelectField({
  name,
  label,
  hint,
  error,
  options,
  ...select
}: Labelled & { options: Option[] } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Frame name={name} label={label} hint={hint} error={error}>
      <select id={name} name={name} {...aria(name, hint, error)} {...select}>
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Frame>
  );
}

type Choice = { value: string; label: string; hint?: string; disabled?: boolean };

type RadioProps = Labelled & { choices: Choice[]; value: string | null; onChange: (value: string) => void };

/** One question with radio answers; a disabled answer says why in its hint. */
export function RadioGroup({ name, label, hint, error, choices, value, onChange }: RadioProps) {
  return (
    <fieldset id={name} className={error ? "field has-error" : "field"} aria-describedby={describedBy(name, hint, error)}>
      <legend>{label}</legend>
      <Note id={`${name}-hint`} text={hint} className="hint" />
      <Note id={`${name}-error`} text={error} className="field-error" />
      {choices.map((choice) => (
        <div className="choice" key={choice.value}>
          <input
            type="radio"
            id={`${name}-${choice.value}`}
            name={name}
            value={choice.value}
            checked={value === choice.value}
            disabled={choice.disabled}
            aria-describedby={choice.hint ? `${name}-${choice.value}-hint` : undefined}
            onChange={() => {
              onChange(choice.value);
            }}
          />
          <label htmlFor={`${name}-${choice.value}`}>{choice.label}</label>
          <Note id={`${name}-${choice.value}-hint`} text={choice.hint} className="hint" />
        </div>
      ))}
    </fieldset>
  );
}

/** A password input with a Show button, so a long password can be checked before it is sent. Its hint sits on the
 * label's line, small and light, so the rule is in view while typing. */
export function PasswordField({ name, label, hint, error, ...input }: Labelled & InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <Frame name={name} label={label} hint={hint} error={error} beside>
      <div className="password">
        <input id={name} name={name} type={shown ? "text" : "password"} spellCheck={false} {...aria(name, hint, error)} {...input} />
        <button type="button" className="password-toggle" aria-controls={name} onClick={() => { setShown(!shown); }}>
          {shown ? "Hide" : "Show"}<span className="visually-hidden"> {label.toLowerCase()}</span>
        </button>
      </div>
    </Frame>
  );
}
