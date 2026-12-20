import { useState } from "react";
import { Form } from "react-router";
import { BrowserForm, Field, FormAlert, useHydrated } from "../components/form";
import { RadioGroup } from "../components/fields";
import { day } from "../dataset/words";
import type { GrantOut } from "../lib/api-types";
import { type SharingResult, resultFor } from "./actions";

function grantee(grant: GrantOut): string {
  if (grant.domain) return `Everyone with an @${grant.domain} email`;
  if (!grant.user_name) return "One person";
  return grant.user_email ? `${grant.user_name} (${grant.user_email})` : grant.user_name;
}

function Revoke({ grant, result }: { grant: GrantOut; result: SharingResult }) {
  const hydrated = useHydrated();
  const problem = resultFor(result, "revoke", grant.id)?.message;
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="revoke" />
      <input type="hidden" name="grant" value={grant.id} />
      <button type="submit" className="link-button danger" disabled={!hydrated} aria-label={`Revoke access for ${grantee(grant)}`}>
        Revoke
      </button>
      {problem ? <FormAlert>{problem}</FormAlert> : null}
    </Form>
  );
}

const KINDS = [
  { value: "person", label: "One person, by email" },
  { value: "domain", label: "Everyone with an email in a domain" },
];

function NewGrant({ result, tomorrow, inAYear }: { result: SharingResult; tomorrow: string; inAYear: string }) {
  const [kind, setKind] = useState("person");
  return (
    <BrowserForm result={resultFor(result, "grant")} legend="Give access" submit={["Give access", "Saving…"]} needs="Giving access" quiet>
      {(fields) => (
        <>
          <input type="hidden" name="intent" value="grant" />
          <RadioGroup name="kind" label="Give access to" choices={KINDS} value={kind} onChange={setKind} />
          <Field name="who" label={kind === "person" ? "Email address" : "Email domain"} hint={kind === "person" ? "They need an account on the hub." : "The email domain of an organisation on the hub, for example icrisat.org."} maxLength={254} error={fields.who} />
          <Field name="expires" type="date" label="Access until" min={tomorrow} defaultValue={inAYear} error={fields.expires} />
        </>
      )}
    </BrowserForm>
  );
}

type Props = { grants: GrantOut[]; result: SharingResult; tomorrow: string; inAYear: string };

/** Access beyond the level: people or whole email domains, each until a date. */
export function Grants({ grants, result, tomorrow, inAYear }: Props) {
  return (
    <section aria-labelledby="grants-h">
      <h2 id="grants-h">Given access</h2>
      {grants.length ? (
        <ul className="plain dataset-rows">
          {grants.map((grant) => (
            <li key={grant.id} className="dataset-row">
              <p className="grantee">
                {grantee(grant)}, until {day(grant.expires_at)}
              </p>
              <Revoke grant={grant} result={result} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No one has been given access beyond the access level.</p>
      )}
      {/* Open while no one has access; it closes again once someone has. */}
      <details className="fold" open={grants.length ? undefined : true}>
        <summary>Give someone access</summary>
        <NewGrant result={result} tomorrow={tomorrow} inAYear={inAYear} />
      </details>
    </section>
  );
}
