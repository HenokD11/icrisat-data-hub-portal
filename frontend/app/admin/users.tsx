/** Users and their access (screen 8): one row each, changed in a fold under the row. */
import { useState } from "react";
import { BrowserForm, useHydrated } from "../components/form";
import { RadioGroup } from "../components/fields";
import type { CategoryOut, OrganisationOut, UserOut } from "../lib/api-types";
import { type AdminResult, resultFor } from "./actions";
import { matches, peopleLine } from "./people";

type Role = UserOut["access"]["role"];

const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "contributor", label: "Contributor", hint: "Shares datasets and asks for access." },
  { value: "curator", label: "Curator", hint: "Also reviews datasets in the categories ticked below." },
  { value: "admin", label: "Administrator", hint: "Also runs this admin area and reviews everything." },
  { value: "disabled", label: "Disabled", hint: "Can't sign in. Their datasets stay." },
];

const ROLE_WORD = Object.fromEntries(ROLES.map((r) => [r.value, r.label])) as Record<Role, string>;

/** The two choices that give or take away a lot ask once more before they are picked. */
const ASK: Partial<Record<Role, (name: string) => string>> = {
  admin: (name) => `Make ${name} an administrator? They can change everyone's access, yours included.`,
  disabled: (name) => `Disable ${name}? They can't sign in until someone gives them a role again.`,
};

type Named = { id: string; name: string; active: boolean };

/** Ticked boxes, one per active choice; inactive ones are kept only if already ticked. */
function Checks({ name, legend, choices, ticked }: { name: string; legend: string; choices: Named[]; ticked: string[] }) {
  const shown = choices.filter((c) => c.active || ticked.includes(c.id));
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      {shown.length ? null : <p className="hint">None yet.</p>}
      {shown.map((c) => (
        <div className="choice" key={c.id}>
          <input type="checkbox" id={`${name}-${c.id}`} name={name} value={c.id} defaultChecked={ticked.includes(c.id)} />
          <label htmlFor={`${name}-${c.id}`}>{c.active ? c.name : `${c.name} (inactive)`}</label>
        </div>
      ))}
    </fieldset>
  );
}

type Lists = { categories: CategoryOut[]; organisations: OrganisationOut[] };

/** Your own role is never yours to change here: one click could lock you out. */
function RoleChoice({ user, self, role, setRole }: { user: UserOut; self: boolean; role: string; setRole: (role: string) => void }) {
  if (self) {
    return (
      <>
        <input type="hidden" name={`role-${user.id}`} value={role} />
        <p className="muted">This is you. Another administrator can change your role.</p>
      </>
    );
  }
  const pick = (next: string) => {
    const ask = ASK[next as Role];
    if (!ask || window.confirm(ask(user.name))) setRole(next);
  };
  return <RadioGroup name={`role-${user.id}`} label="Role" choices={ROLES} value={role} onChange={pick} />;
}

function Change({ user, self, result, lists }: { user: UserOut; self: boolean; result: AdminResult; lists: Lists }) {
  const [role, setRole] = useState<string>(user.access.role);
  const reviews = user.access.role === "curator" ? user.access.category_ids : [];
  return (
    <details className="fold row-fold">
      <summary>
        Change<span className="visually-hidden"> {user.name}:</span> role and organisations
      </summary>
      <BrowserForm result={resultFor(result, "user", user.id)} legend={`Change ${user.name}`} submit={["Save", "Saving…"]} needs="Changing a user" quiet>
        {() => (
          <>
            <input type="hidden" name="intent" value="user" />
            <input type="hidden" name="user" value={user.id} />
            <RoleChoice user={user} self={self} role={role} setRole={setRole} />
            {role === "curator" ? <Checks name={`categories-${user.id}`} legend="Reviews these categories" choices={lists.categories} ticked={reviews} /> : null}
            <Checks name={`organisations-${user.id}`} legend="Belongs to" choices={lists.organisations} ticked={user.organisation_ids} />
          </>
        )}
      </BrowserForm>
    </details>
  );
}

/** Where they belong and, for a curator, what they review: the facts an admin looks for, on the row. */
function about(user: UserOut, names: Record<string, string>): string {
  const orgs = user.organisation_ids.map((id) => names[id] ?? "Unknown organisation").join(", ") || "No organisation";
  if (user.access.role !== "curator") return orgs;
  const reviews = user.access.category_ids.map((id) => names[id] ?? "a removed category").join(", ");
  return `${orgs} · Reviews: ${reviews || "nothing yet"}`;
}

type Props = { users: UserOut[]; meId: string; result: AdminResult; lists: Lists };

function Person({ user, meId, result, lists, names }: Omit<Props, "users"> & { user: UserOut; names: Record<string, string> }) {
  const role = user.access.role;
  return (
    <li className={role === "disabled" ? "dataset-row person off" : "dataset-row person"}>
      <div>
        <p className="row-text">
          <strong>{user.name}</strong> <span className="muted">{user.email}</span>
          {user.id === meId ? <span className="muted"> (you)</span> : null}
        </p>
        <p className="waits">{about(user, names)}</p>
      </div>
      <span className={`badge role ${role}`}>{ROLE_WORD[role]}</span>
      <Change user={user} self={user.id === meId} result={result} lists={lists} />
    </li>
  );
}

const FILTER_FROM = 8; // fewer people than this need no filter box

export function Users({ users, meId, result, lists }: Props) {
  const hydrated = useHydrated();
  const [query, setQuery] = useState("");
  const names = Object.fromEntries([...lists.organisations, ...lists.categories].map((o) => [o.id, o.name]));
  const shown = users.filter((u) => matches(u, query));
  return (
    <section aria-labelledby="users-h">
      <h2 id="users-h">People</h2>
      <p className="my-summary">{peopleLine(users)}</p>
      {hydrated && users.length >= FILTER_FROM ? (
        <>
          <p className="field my-filter">
            <label htmlFor="people-filter">Filter people</label>
            <input id="people-filter" type="search" value={query} placeholder="Type part of a name or email" onChange={(e) => { setQuery(e.target.value); }} />
          </p>
          <p role="status" className="muted">
            {query.trim() ? (shown.length ? `${String(shown.length)} found.` : "No one matches that name or email.") : null}
          </p>
        </>
      ) : null}
      <ul className="plain dataset-rows">
        {shown.map((user) => (
          <Person key={user.id} user={user} meId={meId} result={result} lists={lists} names={names} />
        ))}
      </ul>
    </section>
  );
}
