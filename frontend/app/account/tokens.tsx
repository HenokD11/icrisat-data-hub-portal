/** Personal API tokens: make one (shown once), see when each was used, revoke it. */
import { useState } from "react";
import { Form, Link } from "react-router";
import { BrowserForm, Field, FormStatus, type FieldErrors, attempt, failed, text, useHydrated } from "../components/form";
import { CodeBlock } from "../components/code-block";
import { SelectField } from "../components/fields";
import { day } from "../dataset/words";
import type { CreatedToken, TokenOut } from "../lib/api-types";
import { apiPost, apiWrite } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import { isUuid } from "../lib/ids";
import { left } from "./expiry";

export type TokenResult = { intent: string; fields: FieldErrors; message?: string; created?: CreatedToken } | undefined;

const DAYS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

async function create(form: FormData): Promise<TokenResult> {
  const name = text(form, "name").trim();
  const fields = failed([["name", "Give the token a name.", !name]]);
  if (!name) return { intent: "create", fields };
  try {
    const created = (await apiPost("/auth/tokens", { name, days: Number(text(form, "days") || "30") })) as CreatedToken;
    return { intent: "create", fields, created };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { intent: "create", fields, message: message(error) };
  }
}

async function revoke(form: FormData): Promise<TokenResult> {
  const id = text(form, "token");
  if (!isUuid(id)) return { intent: "revoke", fields: {}, message: "That isn't one of your tokens." };
  const problem = await attempt(() => apiWrite("DELETE", `/auth/tokens/${id}`));
  return problem ? { intent: "revoke", fields: {}, message: problem } : undefined;
}

export function tokenAction(form: FormData): Promise<TokenResult> {
  return text(form, "intent") === "revoke" ? revoke(form) : create(form);
}

/** The secret lives only in this result, in memory: leaving the page drops it for good. */
function ShownOnce({ created }: { created: CreatedToken }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="once-box">
      <FormStatus>Token created. Copy it now: it won&apos;t be shown again.</FormStatus>
      <label htmlFor="new-token">Token “{created.name}”</label>
      <div className="copy-row">
        <input id="new-token" className="data" readOnly value={created.token} aria-describedby="new-token-hint" onFocus={(e) => { e.target.select(); }} />
        <button type="button" className="secondary" onClick={() => void navigator.clipboard.writeText(created.token).then(() => { setCopied(true); })}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="hint" id="new-token-hint">
        Save it as <code className="data">HUB_TOKEN</code>, for example in a password manager or an environment variable.
      </p>
    </div>
  );
}

/** A create result splits in two: the new token to show once, or the form's errors. */
function split(result: TokenResult): { created?: CreatedToken; errors: TokenResult } {
  if (result?.intent !== "create") return { errors: undefined };
  return result.created ? { created: result.created, errors: undefined } : { errors: result };
}

/** Folded once there are tokens: most visits are to check or revoke one. The new secret shows outside the fold. */
export function NewToken({ result, first }: { result: TokenResult; first: boolean }) {
  const { created, errors } = split(result);
  return (
    <section aria-labelledby="new-h" className="admin-add">
      <h2 id="new-h" className="visually-hidden">
        New token
      </h2>
      {created ? <ShownOnce created={created} /> : null}
      <details className="fold" open={first || errors ? true : undefined}>
        <summary>New token</summary>
        <BrowserForm key={created?.id} result={errors} legend="New token" submit={["Create token", "Creating…"]} needs="Creating a token">
          {(fields) => (
            <>
              <input type="hidden" name="intent" value="create" />
              <Field name="name" label="Name" hint="What it is for, e.g. Laptop script." maxLength={100} error={fields.name} />
              <SelectField name="days" label="Expires after" options={DAYS} defaultValue="30" />
            </>
          )}
        </BrowserForm>
      </details>
    </section>
  );
}

/** Revoking breaks every script using the token at once, so it asks first. */
function Revoke({ token }: { token: TokenOut }) {
  const hydrated = useHydrated();
  return (
    <Form method="post" onSubmit={(e) => { if (!window.confirm(`Revoke “${token.name}”? Scripts using it stop working at once.`)) e.preventDefault(); }}>
      <input type="hidden" name="intent" value="revoke" />
      <input type="hidden" name="token" value={token.id} />
      <button type="submit" className="link-button danger" disabled={!hydrated} aria-label={`Revoke ${token.name}`}>
        Revoke
      </button>
    </Form>
  );
}

const BADGE = { expired: "Expired", soon: "Expires soon", fine: null };

function Token({ token, now }: { token: TokenOut; now: number }) {
  const time = left(token.expires_at, now);
  const expires = time.state === "expired" ? `Expired ${day(token.expires_at)}` : `Expires ${day(token.expires_at)} (${time.words})`;
  return (
    <li className={time.state === "expired" ? "dataset-row off" : "dataset-row"}>
      <div>
        <p className="row-text">
          <strong>{token.name}</strong>
        </p>
        <p className="waits">
          Created {day(token.created_at)} · {expires} · Last used {token.last_used_at ? day(token.last_used_at) : "never"}
        </p>
      </div>
      <span className="row-badges">{BADGE[time.state] ? <span className={`badge token-${time.state}`}>{BADGE[time.state]}</span> : null}</span>
      <Revoke token={token} />
    </li>
  );
}

export function TokenList({ tokens, now }: { tokens: TokenOut[]; now: number }) {
  if (!tokens.length) return <p>You have no tokens yet.</p>;
  // Expired ones last: they only wait to be cleared away.
  const sorted = [...tokens].sort((a, b) => Number(Date.parse(a.expires_at) < now) - Number(Date.parse(b.expires_at) < now));
  return (
    <ul className="plain dataset-rows">
      {sorted.map((token) => (
        <Token key={token.id} token={token} now={now} />
      ))}
    </ul>
  );
}

export function Examples({ origin }: { origin: string }) {
  const url = `${origin}/api/v1/search?q=sorghum`;
  return (
    <section aria-labelledby="examples-h">
      <h2 id="examples-h">Using a token</h2>
      <p>
        Save your token in an environment variable named <code className="data">HUB_TOKEN</code>, then send it in the Authorization header. With curl:
      </p>
      <CodeBlock label="Terminal" lang="shell" code={`curl -H "Authorization: Bearer $HUB_TOKEN" "${url}"`} />
      <p>With Python:</p>
      <CodeBlock label="Python" lang="python" code={`import os, requests\n\nr = requests.get("${url}",\n    headers={"Authorization": f"Bearer {os.environ['HUB_TOKEN']}"})\nprint(r.json())`} />
      <p>
        To use the hub from an AI assistant or agent, see <Link to="/ai-tools">For AI tools</Link>.
      </p>
    </section>
  );
}
