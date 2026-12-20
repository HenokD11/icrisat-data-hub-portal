/** A reviewer takes a published dataset down: every published version, with a reason the record keeps. */
import { redirect } from "react-router";
import { BrowserForm, type FieldErrors, attempt, failed, text } from "../components/form";
import { TextAreaField } from "../components/fields";
import { apiPost } from "../lib/browser-api";

export type Withdrawal = { intent: "withdraw"; fields: FieldErrors; message?: string } | undefined;

export async function withdraw(form: FormData, id: string): Promise<Withdrawal | Response> {
  const reason = text(form, "reason").trim();
  const fields = failed([
    ["reason", "Write why the dataset is withdrawn.", !reason],
    ["sure", "Confirm that the files will go.", form.get("sure") !== "yes"],
  ]);
  if (Object.keys(fields).length) return { intent: "withdraw", fields };
  const problem = await attempt(() => apiPost(`/datasets/${id}/status`, { action: "withdraw", reason }));
  return problem ? { intent: "withdraw", fields, message: problem } : redirect(`/datasets/${id}`);
}

function Sure({ error }: { error?: string }) {
  return (
    <div className={error ? "field check has-error" : "field check"}>
      {error ? (
        <p className="field-error" id="sure-error">
          {error}
        </p>
      ) : null}
      <input type="checkbox" id="sure" name="sure" value="yes" aria-invalid={error ? true : undefined} aria-describedby={error ? "sure-error" : undefined} />
      <label htmlFor="sure">I understand the files will no longer be available.</label>
    </div>
  );
}

/** Folded away, with a red button: the one thing here that takes data down. */
export function Withdraw({ result }: { result: Withdrawal }) {
  return (
    <>
      <p>This version is public.</p>
      <details className="fold danger-zone" open={result ? true : undefined}>
        <summary>Withdraw this dataset</summary>
        <p>Withdrawing takes down every published version. The files go away; the record stays citable, with your reason.</p>
        <BrowserForm result={result} legend="Withdraw" submit={["Withdraw dataset", "Withdrawing…"]} needs="Withdrawing a dataset" quiet>
          {(fields) => (
            <>
              <input type="hidden" name="intent" value="withdraw" />
              <TextAreaField name="reason" label="Why it is withdrawn" hint="Readers see this on the dataset page, and the owner gets it as a message." rows={4} maxLength={5000} error={fields.reason} />
              <Sure error={fields.sure} />
            </>
          )}
        </BrowserForm>
      </details>
    </>
  );
}
