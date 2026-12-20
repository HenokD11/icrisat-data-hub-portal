/** Step 1, data held elsewhere: a link takes the place of a file (screen 10). */
import { type SubmitEvent, useEffect, useState } from "react";
import { SelectField } from "../components/fields";
import { ErrorSummary, FormAlert, type FieldErrors, Field, attempt, text, useHydrated } from "../components/form";
import { linkStatus } from "../dataset/words";
import type { DatasetOut, LinkOut, LinkSummary } from "../lib/api-types";
import { apiGetFromBrowser, apiWrite } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import type { Draft } from "./draft";
import { KINDS, type LinkForm, linkProblems, reasonOf } from "./link-rules";

const KIND_WORD: Record<string, string | undefined> = Object.fromEntries(KINDS.map((k) => [k.value, k.label]));
const linkPath = (id: string, name: string) => `/datasets/${id}/draft/links/${encodeURIComponent(name)}`;

// What the owner can do about a link that isn't working.
const NEXT: Record<string, string | undefined> = {
  "Not working": "The hub couldn't reach it. Check the address: the hub only reaches public addresses, and checks again every day.",
  "Not checked": "The hub checks only web addresses (http and https).",
};

function LinkRow({ link, full, onRemove }: { link: LinkSummary; full?: string; onRemove: (link: LinkSummary) => void }) {
  const status = linkStatus(link.status);
  const reason = full === undefined ? undefined : reasonOf(full);
  return (
    <li className="file-row">
      <p className="file-name">
        <span className="file-name">{link.name}</span> <span className="muted">{KIND_WORD[link.kind] ?? link.kind}</span>
      </p>
      <p>{reason ? `${status}: ${reason}` : status}</p>
      {NEXT[status] ? <p className="hint">{NEXT[status]}</p> : null}
      <button type="button" className="link-button" onClick={() => { onRemove(link); }}>
        Remove<span className="visually-hidden"> {link.name}</span>
      </button>
    </li>
  );
}

function read(form: FormData): LinkForm {
  const value = (name: string) => text(form, name).trim();
  return { name: value("link-name"), kind: value("link-kind"), url: value("link-url"), secret_env: value("link-secret") };
}

function AddLink({ draft, say }: { draft: Draft; say: (words: string) => void }) {
  const hydrated = useHydrated();
  const [result, setResult] = useState<{ fields: FieldErrors; message?: string }>();
  const [checking, setChecking] = useState(false);
  const fields = result?.fields ?? {};

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const link = read(new FormData(element));
    const problems = linkProblems(link);
    if (Object.keys(problems).length) {
      setResult({ fields: problems });
      return;
    }
    setResult(undefined);
    setChecking(true);
    say(`Checking the link ${link.name}. This can take up to a minute.`);
    try {
      const body = { kind: link.kind, url: link.url, secret_env: link.secret_env || null };
      draft.setDataset((await apiWrite("PUT", linkPath(draft.dataset.id, link.name), body)) as DatasetOut);
      element.reset();
      say(`${link.name} added`);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setResult({ fields: {}, message: message(error) });
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <ErrorSummary result={result} />
      <form noValidate onSubmit={(event) => void submit(event)}>
        <fieldset disabled={!hydrated || checking}>
          <legend className="visually-hidden">Add a link</legend>
          <Field name="link-name" label="Link name" hint="How the link is listed, such as “Daily soil moisture”." maxLength={100} error={fields["link-name"]} />
          <SelectField name="link-kind" label="Kind of data" options={KINDS} error={fields["link-kind"]} />
          <Field name="link-url" label="Address" hint="The full address, such as https://… or s3://…" inputMode="url" autoComplete="off" error={fields["link-url"]} />
          <details open={!!fields["link-secret"]}>
            <summary>Needs a password or key?</summary>
            <Field
              name="link-secret"
              label="Name of the credential"
              hint="The environment variable that people who use the data set to their own key, such as SOIL_API_KEY. The hub never stores the key itself."
              autoComplete="off"
              error={fields["link-secret"]}
            />
          </details>
          <button type="submit" className="secondary">{checking ? "Checking the link…" : "Add link"}</button>
        </fieldset>
      </form>
    </>
  );
}

/** Links already in the draft, with what the hub's check found, and the form to add one. */
export function StepLinks({ draft, say }: { draft: Draft; say: (words: string) => void }) {
  const [problem, setProblem] = useState<string>();
  const id = draft.dataset.id;
  const { links, version } = draft.dataset;
  // The record holds one word; the owner also gets the check's reason, which only /links gives.
  const [full, setFull] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!links.length) return;
    let current = true;
    apiGetFromBrowser<LinkOut[]>(`/datasets/${id}/links?version=${version}`).then(
      (found) => { if (current) setFull(Object.fromEntries(found.map((l) => [l.name, l.status]))); },
      () => undefined, // without the reason the row still shows the status word
    );
    return () => { current = false; };
  }, [id, version, links]);

  async function remove(link: LinkSummary) {
    const failed = await attempt(async () => {
      await apiWrite("DELETE", linkPath(id, link.name));
      draft.setDataset(await apiGetFromBrowser<DatasetOut>(`/datasets/${id}`));
    });
    setProblem(failed);
    if (!failed) say(`${link.name} removed`);
  }

  return (
    <section aria-labelledby="links-h">
      <h3 id="links-h">Or link to data held elsewhere</h3>
      <p>For data too big to upload or kept in another system. It gets the same description, access and review as a file.</p>
      {problem ? <FormAlert>{problem}</FormAlert> : null}
      {links.length ? (
        <ul className="file-list" aria-label="Links in this draft">
          {links.map((link) => (
            <LinkRow key={link.name} link={link} full={full[link.name]} onRemove={(l) => void remove(l)} />
          ))}
        </ul>
      ) : null}
      {/* Most people upload files: the form waits behind a summary. */}
      <details className="fold">
        <summary>Add a link</summary>
        <AddLink draft={draft} say={say} />
      </details>
    </section>
  );
}
