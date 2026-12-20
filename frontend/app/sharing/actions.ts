/** Sharing writes, from the browser: request decisions, grants and the embargo (owner and reviewers). */
import { type FieldErrors, attempt, failed, text } from "../components/form";
import { apiPost, apiWrite } from "../lib/browser-api";
import { isUuid } from "../lib/ids";

/** `key` names the request or grant a result belongs to, so only its form shows it. */
export type SharingResult = { intent: string; key?: string; fields: FieldErrors; message?: string } | undefined;

type Act = (form: FormData, id: string) => Promise<SharingResult>;

/** Today in UTC, as the API compares dates. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

const LATER = "Pick a date after today.";

async function call(intent: string, key: string | undefined, write: () => Promise<unknown>): Promise<SharingResult> {
  const message = await attempt(write);
  return message ? { intent, key, fields: {}, message } : undefined;
}

function invalid(intent: string, key: string | undefined, fields: FieldErrors): SharingResult {
  return Object.keys(fields).length ? { intent, key, fields } : undefined;
}

const decide: Act = (form, id) => {
  const rid = text(form, "request");
  if (!isUuid(rid)) return Promise.resolve({ intent: "decide", fields: {}, message: "That request isn't on this dataset." });
  const path = `/datasets/${id}/access-requests/${rid}/decision`;
  if (text(form, "decision") === "refuse") {
    const reason = text(form, `reason-${rid}`).trim();
    return call("refuse", rid, () => apiPost(path, { decision: "refuse", reason: reason || null }));
  }
  const expires = text(form, `expires-${rid}`);
  const problem = invalid("approve", rid, failed([[`expires-${rid}`, LATER, !(expires > today())]]));
  return problem ? Promise.resolve(problem) : call("approve", rid, () => apiPost(path, { decision: "approve", expires }));
};

const grant: Act = (form, id) => {
  const kind = text(form, "kind") === "domain" ? "domain" : "person";
  const who = text(form, "who").trim().replace(/^@/, "");
  const expires = text(form, "expires");
  const problem = invalid("grant", undefined, failed([
    ["who", kind === "person" ? "Write their email address." : "Write the email domain, e.g. cgiar.org.", !who],
    ["expires", LATER, !(expires > today())],
  ]));
  if (problem) return Promise.resolve(problem);
  const body = kind === "person" ? { kind, email: who, expires } : { kind, domain: who, expires };
  return call("grant", undefined, () => apiPost(`/datasets/${id}/grants`, body));
};

const revoke: Act = (form, id) => {
  const gid = text(form, "grant");
  if (!isUuid(gid)) return Promise.resolve({ intent: "revoke", fields: {}, message: "That grant isn't on this dataset." });
  return call("revoke", gid, () => apiWrite("DELETE", `/datasets/${id}/grants/${gid}`));
};

const embargo: Act = (form, id) => {
  const until = text(form, "until");
  const reason = text(form, "embargo-reason").trim();
  const problem = invalid("embargo", undefined, failed([
    ["until", LATER, !(until > today())],
    ["embargo-reason", "Say why the data is held back.", !reason],
  ]));
  return problem ? Promise.resolve(problem) : call("embargo", undefined, () => apiWrite("PUT", `/datasets/${id}/embargo`, { until, reason }));
};

const lift: Act = (_form, id) => call("lift", undefined, () => apiWrite("DELETE", `/datasets/${id}/embargo`));

const ACTS: Record<string, Act> = { decide, grant, revoke, embargo, lift };

export function share(form: FormData, id: string): Promise<SharingResult> {
  const act = ACTS[text(form, "intent")];
  return act ? act(form, id) : Promise.resolve({ intent: "", fields: {}, message: "Something went wrong. Reload the page." });
}

/** The result for one form: its intent, and its request or grant when it has one. */
export function resultFor(result: SharingResult, intent: string, key?: string): SharingResult {
  return result?.intent === intent && result.key === key ? result : undefined;
}
