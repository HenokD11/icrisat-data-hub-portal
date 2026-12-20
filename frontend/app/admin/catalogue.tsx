/** Organisations and categories: add, change, deactivate and reactivate (screen 8). */
import type { ReactNode } from "react";
import { BrowserForm, Field } from "../components/form";
import type { CategoryOut, OrganisationOut } from "../lib/api-types";
import { type AdminResult, resultFor } from "./actions";

/** Active ones first, so the inactive ones gather at the end of the list. */
const activeFirst = <T extends { active: boolean }>(items: T[]) => [...items].sort((a, b) => Number(!a.active) - Number(!b.active));

/** A fold under a row; the item's name is there for screen readers, the eye already has it from the row. */
function RowFold({ verb, label, danger, children }: { verb: string; label: string; danger?: boolean; children: ReactNode }) {
  return (
    <details className={danger ? "fold row-fold danger-zone" : "fold row-fold"}>
      <summary>
        {verb}
        <span className="visually-hidden"> {label}</span>
      </summary>
      {children}
    </details>
  );
}

/** Turning off (in red) or on, behind a fold so it is never one stray click; `warning` says what it does. */
function Switch({ intent, idName, id, active, label, warning, result }: { intent: string; idName: string; id: string; active: boolean; label: string; warning: string; result: AdminResult }) {
  const verb = active ? "Deactivate" : "Reactivate";
  return (
    <RowFold verb={verb} label={label} danger={active}>
      <p>{active ? warning : "It can be chosen again."}</p>
      <BrowserForm result={resultFor(result, `${idName}-switch`, id)} legend={`${verb} ${label}`} submit={[verb, "Saving…"]} needs={active ? "Deactivating" : "Reactivating"} quiet>
        {() => (
          <>
            <input type="hidden" name="intent" value={intent} />
            <input type="hidden" name={idName} value={id} />
            <input type="hidden" name="active" value={String(!active)} />
          </>
        )}
      </BrowserForm>
    </RowFold>
  );
}

/** "Add an organisation": folded at the top of the page; the region keeps its name for the form inside. */
function AddFold({ id, title, open, children }: { id: string; title: string; open: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="admin-add">
      <details className="fold" open={open || undefined}>
        <summary id={id}>{title}</summary>
        {children}
      </details>
    </section>
  );
}

const BLANK = { name: "", ror_id: "", domains: [] as string[], is_cgiar: false };

function OrganisationFields({ keyed, org = BLANK, fields }: { keyed: string; org?: Pick<OrganisationOut, "name" | "ror_id" | "domains" | "is_cgiar">; fields: Record<string, string> }) {
  return (
    <>
      <Field name={`name-${keyed}`} label="Name" defaultValue={org.name} maxLength={200} error={fields[`name-${keyed}`]} />
      <Field name={`ror-${keyed}`} label="ROR ID (optional)" hint="For example https://ror.org/0593p4448" defaultValue={org.ror_id ?? ""} />
      <Field name={`domains-${keyed}`} label="Email domains (optional)" hint="Separate them with commas, e.g. icrisat.org, cgiar.org" defaultValue={org.domains.join(", ")} />
      <div className="field check">
        <input type="checkbox" id={`cgiar-${keyed}`} name={`cgiar-${keyed}`} defaultChecked={org.is_cgiar} />
        <label htmlFor={`cgiar-${keyed}`}>A CGIAR centre</label>
      </div>
    </>
  );
}

function OrgFacts({ org }: { org: OrganisationOut }) {
  return (
    <p className="waits">
      {org.domains.length ? org.domains.map((d) => <code key={d} className="data chip">@{d}</code>) : "No email domains"}
      {org.ror_id ? (
        <>
          {" · "}
          <a href={org.ror_id}>ROR</a>
        </>
      ) : null}
    </p>
  );
}

function Organisation({ org, result }: { org: OrganisationOut; result: AdminResult }) {
  return (
    <li className={org.active ? "dataset-row" : "dataset-row off"}>
      <div>
        <p className="row-text">
          <strong>{org.name}</strong>
        </p>
        <OrgFacts org={org} />
      </div>
      <span className="row-badges">
        {org.is_cgiar ? <span className="badge access cgiar">CGIAR</span> : null}
        {org.active ? null : <span className="badge">Inactive</span>}
      </span>
      <div className="row-folds">
        <RowFold verb="Change" label={org.name}>
          <BrowserForm result={resultFor(result, "organisation", org.id)} legend={`Change ${org.name}`} submit={["Save", "Saving…"]} needs="Changing an organisation" quiet>
            {(fields) => (
              <>
                <input type="hidden" name="intent" value="change-organisation" />
                <input type="hidden" name="organisation" value={org.id} />
                <OrganisationFields keyed={org.id} org={org} fields={fields} />
              </>
            )}
          </BrowserForm>
        </RowFold>
        <Switch intent="change-organisation" idName="organisation" id={org.id} active={org.active} label={org.name} result={result}
          warning="Its members lose their membership now, and reactivating won't give it back. Its datasets stay." />
      </div>
    </li>
  );
}

export function Organisations({ organisations, result }: { organisations: OrganisationOut[]; result: AdminResult }) {
  const added = resultFor(result, "organisation", "new");
  return (
    <>
      <AddFold id="new-org-h" title="Add an organisation" open={Boolean(added)}>
        <BrowserForm key={organisations.length} result={added} legend="Add an organisation" submit={["Add organisation", "Adding…"]} needs="Adding an organisation">
          {(fields) => (
            <>
              <input type="hidden" name="intent" value="add-organisation" />
              <OrganisationFields keyed="new" fields={fields} />
            </>
          )}
        </BrowserForm>
      </AddFold>
      <section aria-labelledby="orgs-h">
        <h2 id="orgs-h" className="visually-hidden">
          Organisations
        </h2>
        <ul className="plain dataset-rows">
          {activeFirst(organisations).map((org) => (
            <Organisation key={org.id} org={org} result={result} />
          ))}
        </ul>
      </section>
    </>
  );
}

function Category({ cat, result }: { cat: CategoryOut; result: AdminResult }) {
  return (
    <li className={cat.active ? "dataset-row" : "dataset-row off"}>
      <p className="row-text">
        <strong>{cat.name}</strong>
      </p>
      <span className="row-badges">{cat.active ? null : <span className="badge">Inactive</span>}</span>
      <div className="row-folds">
        <RowFold verb="Rename" label={cat.name}>
          <BrowserForm result={resultFor(result, "category", cat.id)} legend={`Rename ${cat.name}`} submit={["Save", "Saving…"]} needs="Renaming a category" quiet>
            {(fields) => (
              <>
                <input type="hidden" name="intent" value="change-category" />
                <input type="hidden" name="category" value={cat.id} />
                <Field name={`name-${cat.id}`} label="Name" defaultValue={cat.name} maxLength={200} error={fields[`name-${cat.id}`]} />
              </>
            )}
          </BrowserForm>
        </RowFold>
        <Switch intent="change-category" idName="category" id={cat.id} active={cat.active} label={cat.name} result={result}
          warning="Its curators stop reviewing it now, and reactivating won't give that back. New datasets can't choose it." />
      </div>
    </li>
  );
}

export function Categories({ categories, result }: { categories: CategoryOut[]; result: AdminResult }) {
  const added = resultFor(result, "category", "new");
  return (
    <>
      <AddFold id="new-cat-h" title="Add a category" open={Boolean(added)}>
        <BrowserForm key={categories.length} result={added} legend="Add a category" submit={["Add category", "Adding…"]} needs="Adding a category">
          {(fields) => (
            <>
              <input type="hidden" name="intent" value="add-category" />
              <Field name="name-new" label="Name" maxLength={200} error={fields["name-new"]} />
            </>
          )}
        </BrowserForm>
      </AddFold>
      <section aria-labelledby="cats-h">
        <h2 id="cats-h" className="visually-hidden">
          Categories
        </h2>
        <ul className="plain dataset-rows">
          {activeFirst(categories).map((cat) => (
            <Category key={cat.id} cat={cat} result={result} />
          ))}
        </ul>
      </section>
    </>
  );
}
