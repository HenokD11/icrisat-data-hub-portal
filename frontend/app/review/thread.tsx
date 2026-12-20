/** A dataset's review thread, shared by the owner's Messages page and the curator's review page. */
import { useEffect } from "react";
import { BrowserForm, type FieldErrors, FormStatus, attempt, failed, text } from "../components/form";
import { TextAreaField } from "../components/fields";
import { day } from "../dataset/words";
import type { MessageOut } from "../lib/api-types";
import { apiPost } from "../lib/browser-api";

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

/** "Dec 18, 2026, 20:55 UTC": the hub's date, then the time, as everyone reads it in UTC. */
const when = (at: string) => `${day(at)}, ${TIME.format(new Date(at))} UTC`;

export type SendResult = { intent: "message"; fields: FieldErrors; message?: string; sent?: boolean } | undefined;

/** The thread, oldest first. Your own messages say "You" on a light green card; the other side's keep their name. */
export function Thread({ messages, me, empty }: { messages: MessageOut[]; me: string; empty: string }) {
  if (!messages.length) {
    return (
      <p className="no-results">
        <strong>0</strong> messages. {empty}
      </p>
    );
  }
  return (
    <ol className="plain thread">
      {messages.map((m) => (
        <li key={m.id} className={m.author_id === me ? "mine" : undefined}>
          <p className="muted">
            <strong className="author">{m.author_id === me ? "You" : m.author_name}</strong> · {when(m.at)}
          </p>
          {m.body.split(/\n\s*\n/).map((para, index) => <p key={index}>{para}</p>)}
        </li>
      ))}
    </ol>
  );
}

/** The newest message beside the decision: on a resubmission it is usually the owner's answer. */
export function Latest({ messages }: { messages: MessageOut[] }) {
  const last = messages.at(-1);
  if (!last) return null;
  return (
    <section aria-labelledby="latest-h" className="about-panel latest">
      <h2 id="latest-h">Latest message</h2>
      <p className="muted">
        {last.author_name} · {when(last.at)}
      </p>
      <p className="latest-body">{last.body}</p>
      <p>
        <a href="#messages-h">All messages ({messages.length})</a>
      </p>
    </section>
  );
}

/** Post the form's message; undefined when it was sent. */
export async function sendMessage(form: FormData, id: string): Promise<SendResult> {
  const body = text(form, "body").trim();
  const fields = failed([["body", "Write a message.", !body]]);
  if (Object.keys(fields).length) return { intent: "message", fields };
  const problem = await attempt(() => apiPost(`/datasets/${id}/messages`, { body }));
  return problem ? { intent: "message", fields, message: problem } : { intent: "message", fields, sent: true };
}

type FormProps = { count: number; result: SendResult; label: string; hint: string; quiet?: boolean };

/** Once a message is sent and shows in the thread, the box empties, says so, and keeps the cursor for a follow-up.
 * The form stays mounted: a remounted one starts disabled until hydrated and could not take focus. */
export function MessageForm({ count, result, label, hint, quiet }: FormProps) {
  const sent = Boolean(result?.sent);
  useEffect(() => {
    const box = document.getElementById("body");
    if (!sent || !(box instanceof HTMLTextAreaElement)) return;
    box.value = "";
    box.focus();
  }, [sent, count]);
  return (
    <>
      {sent ? <FormStatus>Message sent.</FormStatus> : null}
      <BrowserForm result={result} legend="New message" submit={["Send", "Sending…"]} needs="Sending a message" quiet={quiet}>
        {(fields) => (
          <>
            <input type="hidden" name="intent" value="message" />
            <TextAreaField name="body" label={label} hint={hint} rows={4} maxLength={5000} error={fields.body} />
          </>
        )}
      </BrowserForm>
    </>
  );
}
