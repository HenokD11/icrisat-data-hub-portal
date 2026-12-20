import { useEffect, useRef, useState } from "react";
import { useActionData, useRouteLoaderData } from "react-router";
import { BrowserForm, FormStatus, type FieldErrors, attempt, failed, text } from "../components/form";
import { apiPost } from "../lib/browser-api";
import { ApiError } from "../lib/errors";
import { isUuid } from "../lib/ids";
import type { loader as rootLoader } from "../root";
import { type Dataset, day } from "./words";

export type RequestResult = { fields: FieldErrors; message?: string } | { sent: true; purpose: string } | undefined;

// shortcut: the API can't tell a requester about their own pending request, so this browser remembers it;
// another browser shows the form again (sending then lands on "Request sent"). Upgrade when the API says.
const ASKED = "hub-asked:";

function remember(datasetId: string) {
  try {
    localStorage.setItem(ASKED + datasetId, new Date().toISOString());
  } catch {
    // storage off (private mode): the page just won't remember
  }
}

function askedOn(datasetId: string): string | null {
  try {
    return localStorage.getItem(ASKED + datasetId);
  } catch {
    return null;
  }
}

/** Asking twice is the same as asking once: an earlier pending request counts as sent. */
async function send(datasetId: string, agreement: object) {
  try {
    await apiPost(`/datasets/${datasetId}/access-requests`, agreement);
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "request_pending")) throw error;
  }
}

/** Runs in the browser from the dataset route's clientAction: one request, with the reason. */
export async function requestAccess(datasetId: string, form: FormData): Promise<RequestResult> {
  if (!isUuid(datasetId)) return { fields: {}, message: "This address is not a dataset." };
  const purpose = text(form, "purpose").trim();
  const fields = failed([
    ["purpose", "Say what you will use the data for.", !purpose],
    ["purpose", "Keep it to 5,000 characters or fewer.", Array.from(purpose).length > 5000],
    ["agreement", "Tick both to send your request.", !form.has("no_reidentification") || !form.has("no_passing_on")],
  ]);
  if (Object.keys(fields).length) return { fields };
  // The API keeps this agreement in its audit log; both promises must be true.
  const agreement = { purpose, no_reidentification: true, no_passing_on: true };
  const problem = await attempt(() => send(datasetId, agreement));
  if (problem) return { fields, message: problem };
  remember(datasetId);
  return { sent: true, purpose };
}

function Purpose({ error }: { error?: string }) {
  return (
    <div className={error ? "field has-error" : "field"}>
      <label htmlFor="purpose">What will you use the data for?</label>
      <p className="hint" id="purpose-hint">
        Name your project or organisation, and say how you will use and cite the data.
      </p>
      {error ? (
        <p className="field-error" id="purpose-error">
          {error}
        </p>
      ) : null}
      <textarea id="purpose" name="purpose" rows={5} aria-invalid={error ? true : undefined} aria-describedby={error ? "purpose-hint purpose-error" : "purpose-hint"} />
    </div>
  );
}

function Agree({ name, label, error }: { name: string; label: string; error?: string }) {
  return (
    <div className="field check">
      <input type="checkbox" id={name} name={name} aria-invalid={error ? true : undefined} aria-describedby={error ? "agreement-error" : undefined} />
      <label htmlFor={name}>{label}</label>
    </div>
  );
}

function Agreement({ error }: { error?: string }) {
  return (
    <fieldset className={error ? "agreement has-error" : "agreement"} id="agreement">
      <legend>If the owner gives you access, you agree to:</legend>
      {error ? (
        <p className="field-error" id="agreement-error">
          {error}
        </p>
      ) : null}
      <Agree name="no_reidentification" label="Not try to identify any person in the data" error={error} />
      <Agree name="no_passing_on" label="Not pass the data on to anyone else" error={error} />
    </fieldset>
  );
}

type Sent = { owner: string; on: string | null; purpose?: string; again?: () => void };

/** After asking: who has it, where the answer shows, and what was sent. */
function RequestSent({ owner, on, purpose, again }: Sent) {
  return (
    <>
      <h2>Request sent</h2>
      <FormStatus>
        {owner} has your request{on ? ` from ${day(on)}` : ""}. Come back to this page: once they give you access, the download appears here.
      </FormStatus>
      {purpose ? (
        <blockquote className="request-sent-purpose">
          <p className="label">What you wrote</p>
          <p>{purpose}</p>
        </blockquote>
      ) : null}
      {again ? (
        <p className="muted">
          Told no, or want to change your reason?{" "}
          <button type="button" className="link-button" onClick={again}>
            Ask again
          </button>
        </p>
      ) : null}
    </>
  );
}

/** On phones the form opens on a tap, so it doesn't push the description a screen down. */
function useOpenOnWide() {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (details.current && matchMedia("(max-width: 55.99rem)").matches) details.current.open = false;
  }, []);
  return details;
}

function useAskedOn(datasetId: string) {
  const [on, setOn] = useState<string | null>(null);
  useEffect(() => {
    setOn(askedOn(datasetId));
  }, [datasetId]);
  const forget = () => {
    localStorage.removeItem(ASKED + datasetId);
    setOn(null);
  };
  return { on, forget };
}

function Intro({ owner, conditions }: { owner: string; conditions?: string | null }) {
  return (
    <>
      <h2>Request access to the data</h2>
      <p>{owner} decides who gets the data.</p>
      {conditions ? (
        <blockquote className="owner-conditions">
          <p className="label">The owner&apos;s conditions</p>
          <p>{conditions}</p>
        </blockquote>
      ) : null}
    </>
  );
}

/** PORTAL.md: tell requesters the owner sees who they are. */
function Privacy() {
  const email = useRouteLoaderData<typeof rootLoader>("root")?.user?.email;
  return email ? <p className="request-privacy">Sent with your name and email ({email}).</p> : null;
}

/** Signed in without access: say who decides and what they ask, and send a request. */
export function RequestAccess({ dataset }: { dataset: Dataset }) {
  const result = useActionData<RequestResult>();
  const asked = useAskedOn(dataset.id);
  const details = useOpenOnWide();
  const owner = dataset.owner_name ?? "The owner";
  if (result && "sent" in result) return <RequestSent owner={owner} on={null} purpose={result.purpose} />;
  if (asked.on) return <RequestSent owner={owner} on={asked.on} again={asked.forget} />;
  return (
    <>
      <Intro owner={owner} conditions={dataset.metadata.access_conditions} />
      <details className="request-form" open ref={details}>
        <summary>Fill in a request</summary>
        <BrowserForm result={result} legend="Your request" submit={["Request access", "Sending…"]} needs="Requesting access">
          {(fields) => (
            <>
              <Purpose error={fields.purpose} />
              <Agreement error={fields.agreement} />
              <Privacy />
            </>
          )}
        </BrowserForm>
      </details>
    </>
  );
}
