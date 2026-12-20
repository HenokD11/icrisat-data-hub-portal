/** A curator's decision on a submitted version: publish, or return it with a reason. */
import { redirect } from "react-router";
import { BrowserForm, type FieldErrors, attempt, text } from "../components/form";
import { TextAreaField } from "../components/fields";
import { ACCESS, type Dataset } from "../dataset/words";
import type { Diff } from "../lib/api-types";
import { apiGetFromBrowser, apiPost } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import type { SendResult } from "./thread";
import { Withdraw, type Withdrawal } from "./withdraw";

export type Decision = { intent: "publish" | "return"; fields: FieldErrors; message?: string; looser?: string } | undefined;

const WIDER = "This version gives wider access than the released one.";

function word(level: unknown): string {
  return typeof level === "string" && level in ACCESS ? ACCESS[level as keyof typeof ACCESS].word : "not set";
}

/** The access change in words, from the diff against the last release. */
async function accessChange(id: string, form: FormData): Promise<string> {
  const query = new URLSearchParams({ before: text(form, "before"), after: text(form, "after") });
  try {
    const diff = await apiGetFromBrowser<Diff>(`/datasets/${id}/diff?${query.toString()}`);
    const change = diff.metadata.find((c) => c.field === "access_level");
    return change ? `Access changes from ${word(change.before)} to ${word(change.after)}.` : WIDER;
  } catch {
    return WIDER; // the warning matters more than its detail
  }
}

async function publish(form: FormData, id: string): Promise<Decision | Response> {
  try {
    await apiPost(`/datasets/${id}/status`, { action: "publish", approve_looser_access: text(form, "approve") === "yes" });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === "looser_access") return { intent: "publish", fields: {}, looser: await accessChange(id, form) };
    return { intent: "publish", fields: {}, message: message(error) };
  }
  return redirect(`/datasets/${id}`);
}

async function giveBack(form: FormData, id: string): Promise<Decision | Response> {
  const reason = text(form, "reason").trim();
  if (!reason) return { intent: "return", fields: { reason: "Write what the owner needs to change." } };
  const problem = await attempt(() => apiPost(`/datasets/${id}/status`, { action: "return", reason }));
  return problem ? { intent: "return", fields: {}, message: problem } : redirect("/review");
}

export function decide(form: FormData, id: string): Promise<Decision | Response> {
  return text(form, "intent") === "return" ? giveBack(form, id) : publish(form, id);
}

function PublishForm({ dataset, result, looser }: { dataset: Dataset; result: Decision; looser: boolean }) {
  return (
    <BrowserForm result={result} legend="Publish" submit={looser ? ["Publish with wider access", "Publishing…"] : ["Publish", "Publishing…"]} needs="Publishing">
      {() => (
        <>
          <input type="hidden" name="intent" value="publish" />
          <input type="hidden" name="before" value={dataset.released[0] ?? ""} />
          <input type="hidden" name="after" value={dataset.version} />
          {looser ? <input type="hidden" name="approve" value="yes" /> : null}
        </>
      )}
    </BrowserForm>
  );
}

/** A publish that would loosen access first shows the change and asks again. */
function Publish({ dataset, result }: { dataset: Dataset; result: Decision }) {
  const looser = result?.looser;
  return (
    <>
      {looser ? <p className="form-error" role="alert">{looser} Publish anyway?</p> : <p>Publishing makes this version public; the owner is told.</p>}
      <PublishForm dataset={dataset} result={looser ? undefined : result} looser={Boolean(looser)} />
    </>
  );
}

function GiveBack({ result }: { result: Decision }) {
  return (
    <details className="fold" open={result ? true : undefined}>
      <summary>Return for changes</summary>
      <BrowserForm result={result} legend="Return for changes" submit={["Return to owner", "Returning…"]} needs="Returning a dataset" quiet>
        {(fields) => (
          <>
            <input type="hidden" name="intent" value="return" />
            <TextAreaField name="reason" label="What needs to change" hint="The owner sees this, and it is added to the messages." rows={4} maxLength={5000} error={fields.reason} />
          </>
        )}
      </BrowserForm>
    </details>
  );
}

type Acted = Decision | Withdrawal | SendResult;

/** Each form shows only its own result. */
function only(result: Acted, intent: string): Decision {
  return result?.intent === intent ? (result as Decision) : undefined;
}

function Choices({ dataset, result }: { dataset: Dataset; result: Acted }) {
  if (dataset.status === "published") return <Withdraw result={result?.intent === "withdraw" ? result : undefined} />;
  if (dataset.status !== "submitted") return <p>This version is not waiting for review.</p>;
  return (
    <>
      <Publish dataset={dataset} result={only(result, "publish")} />
      <GiveBack result={only(result, "return")} />
    </>
  );
}

/** What a reviewer can do with the version on screen, in one panel beside the reading. */
export function Decide({ dataset, result }: { dataset: Dataset; result: Acted }) {
  return (
    <section aria-labelledby="decide-h" className="about-panel decide">
      <h2 id="decide-h">Your decision</h2>
      <Choices dataset={dataset} result={result} />
    </section>
  );
}
