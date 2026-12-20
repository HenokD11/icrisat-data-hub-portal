/** Inviting someone new and the invitations still waiting (screen 8). */
import { useState } from "react";
import { Form } from "react-router";
import { BrowserForm, Field, FormAlert, FormStatus, useHydrated } from "../components/form";
import { day } from "../dataset/words";
import type { Pending } from "../lib/api-types";
import { type AdminResult, resultFor } from "./actions";

/** The link lives only in this result, in memory: leaving the page drops it for good. */
function InviteLink({ invited, origin }: { invited: NonNullable<NonNullable<AdminResult>["invited"]>; origin: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${origin}/activate#token=${invited.token}`;
  return (
    // One status region around the sentence, the link and its buttons, so they are announced and found together.
    <div role="status" className="once-box">
      <p className="form-success">
        Send this link to {invited.email} now. It won&apos;t be shown again. It works until {day(invited.expires_at)}.
      </p>
      <label htmlFor="invite-link">Activation link</label>
      <div className="copy-row">
        <input
          id="invite-link"
          className="data"
          readOnly
          value={link}
          onFocus={(e) => {
            e.target.select();
          }}
        />
        <button
          type="button"
          className="secondary"
          onClick={() =>
            void navigator.clipboard.writeText(link).then(() => {
              setCopied(true);
            })
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <CancelButton id={invited.id} />
    </div>
  );
}

function CancelButton({ id }: { id: string }) {
  const hydrated = useHydrated();
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="uninvite" />
      <input type="hidden" name="invitation" value={id} />
      <button type="submit" className="link-button danger" disabled={!hydrated}>
        Cancel this invitation
      </button>
    </Form>
  );
}

function Expiry({ until }: { until: string }) {
  if (Date.parse(until) < Date.now()) return <span className="badge">Expired</span>;
  return <span className="waits">Works until {day(until)}</span>;
}

/** Invitations not yet used, so they can be cancelled after the link is gone from the page. */
export function Waiting({ invitations }: { invitations: Pending[] }) {
  if (!invitations.length) return null;
  return (
    <section aria-labelledby="waiting-h">
      <h2 id="waiting-h">Waiting to be accepted</h2>
      <ul className="plain dataset-rows">
        {invitations.map((i) => (
          <li key={i.id} className="dataset-row">
            <p className="row-text">
              <strong>{i.email}</strong> <Expiry until={i.expires_at} />
            </p>
            <CancelButton id={i.id} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Cancelled({ result }: { result: AdminResult }) {
  const cancelled = resultFor(result, "uninvite");
  if (!cancelled) return null;
  return cancelled.message ? <FormAlert>{cancelled.message}</FormAlert> : <FormStatus>Invitation cancelled. The link no longer works.</FormStatus>;
}

/** Folded away: inviting is occasional. The one-time link shows outside the fold, so it can't be missed. */
export function Invite({ result, origin }: { result: AdminResult; origin: string }) {
  const mine = resultFor(result, "invite");
  const invited = mine?.invited;
  return (
    <section aria-labelledby="invite-h" className="admin-add">
      <h2 id="invite-h" className="visually-hidden">
        Invite someone
      </h2>
      {invited ? <InviteLink invited={invited} origin={origin} /> : null}
      <Cancelled result={result} />
      <InviteForm mine={mine} />
    </section>
  );
}

function InviteForm({ mine }: { mine: AdminResult }) {
  const invited = mine?.invited;
  return (
    <details className="fold" open={mine ? true : undefined}>
      <summary>Invite someone</summary>
      <p>They get a Contributor account. The hub doesn&apos;t email them: you send the link yourself.</p>
      <BrowserForm key={invited?.id} result={invited ? undefined : mine} legend="Invite someone" submit={["Create invitation", "Creating…"]} needs="Inviting someone">
        {(fields) => (
          <>
            <input type="hidden" name="intent" value="invite" />
            <Field name="email" type="email" label="Their email address" autoComplete="off" maxLength={254} error={fields.email} />
          </>
        )}
      </BrowserForm>
    </details>
  );
}
