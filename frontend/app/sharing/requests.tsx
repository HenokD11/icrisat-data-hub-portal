import { BrowserForm, Field } from "../components/form";
import { TextAreaField } from "../components/fields";
import { day } from "../dataset/words";
import type { RequestOut } from "../lib/api-types";
import { type SharingResult, resultFor } from "./actions";

/** Who asked: their name and email, which only the owner and reviewers see. */
function who(request: RequestOut): string {
  if (!request.user_name) return "Someone with an account";
  return request.user_email ? `${request.user_name} (${request.user_email})` : request.user_name;
}

function Pending({ request, result, tomorrow, inAYear }: { request: RequestOut; result: SharingResult; tomorrow: string; inAYear: string }) {
  // Approve and Refuse each show only their own result.
  const approved = resultFor(result, "approve", request.id);
  const refused = resultFor(result, "refuse", request.id);
  return (
    <li className="needs-you">
      <h3>
        {who(request)} asked on {day(request.created_at)}
      </h3>
      <p>
        Purpose: <q>{request.purpose}</q>
      </p>
      <BrowserForm result={approved} legend="Approve" submit={["Approve", "Approving…"]} needs="Approving a request">
        {(fields) => (
          <>
            <input type="hidden" name="intent" value="decide" />
            <input type="hidden" name="request" value={request.id} />
            <input type="hidden" name="decision" value="approve" />
            <Field name={`expires-${request.id}`} type="date" label="Access until" min={tomorrow} defaultValue={inAYear} error={fields[`expires-${request.id}`]} />
          </>
        )}
      </BrowserForm>
      <details className="fold">
        <summary>Refuse with a reason</summary>
        <BrowserForm result={refused} legend="Refuse" submit={["Refuse", "Refusing…"]} needs="Refusing a request" quiet>
          {() => (
            <>
              <input type="hidden" name="intent" value="decide" />
              <input type="hidden" name="request" value={request.id} />
              <input type="hidden" name="decision" value="refuse" />
              <TextAreaField name={`reason-${request.id}`} label="Reason for refusing (optional)" hint="The requester is told the decision." rows={2} maxLength={5000} />
            </>
          )}
        </BrowserForm>
      </details>
    </li>
  );
}

const DECIDED: Record<RequestOut["status"], string> = { pending: "Pending", approved: "Approved", refused: "Refused" };

type Props = { requests: RequestOut[]; result: SharingResult; tomorrow: string; inAYear: string };

export function Requests({ requests, result, tomorrow, inAYear }: Props) {
  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending");
  return (
    <section aria-labelledby="requests-h">
      <h2 id="requests-h">Access requests</h2>
      {pending.length ? (
        <ul className="plain needs-you-list">
          {pending.map((r) => <Pending key={r.id} request={r} result={result} tomorrow={tomorrow} inAYear={inAYear} />)}
        </ul>
      ) : (
        <p className="muted">No requests waiting.</p>
      )}
      {decided.length ? (
        <>
          <h3>Decided</h3>
          <ul className="plain dataset-rows">
            {decided.map((r) => (
              <li key={r.id} className="dataset-row">
                <p className="grantee">
                  {DECIDED[r.status]} · {who(r)} asked {day(r.created_at)}: <q>{r.purpose}</q>
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
