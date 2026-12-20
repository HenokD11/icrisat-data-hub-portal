import { safeHref } from "../lib/safe";
import type { Signpost } from "../lib/signposts";
import { ACCESS, type Dataset, day } from "./words";

function Licence({ dataset, signs }: { dataset: Dataset; signs: Signpost[] }) {
  const licence = dataset.metadata.licence;
  if (!licence) return null;
  const href = safeHref(signs.find((sign) => sign.rel === "license")?.href); // the API's address for the licence
  return (
    <>
      <h3>Licence</h3>
      <p>{href ? <a href={href}>{licence}</a> : licence}. Reuse the data under its terms and cite it as shown above.</p>
    </>
  );
}

function Embargo({ dataset }: { dataset: Dataset }) {
  if (!dataset.embargo_reason) return null;
  return (
    <>
      <h3>Embargo</h3>
      <p>
        {dataset.embargo_until ? `The files are held back until ${day(dataset.embargo_until)}. ` : "The files are held back for now. "}
        {dataset.embargo_reason}
      </p>
    </>
  );
}

function Contact({ contact }: { contact: Dataset["metadata"]["contact"] }) {
  if (!contact) return null; // the API sends it to signed-in people only
  return (
    <>
      <h3>Contact</h3>
      <p>
        {contact.name} · {/[?#&]/.test(contact.email) ? contact.email : <a href={`mailto:${contact.email}`}>{contact.email}</a>}
      </p>
    </>
  );
}

/** Never a dead end: point at the box that says how to get the files. */
function GetData({ dataset }: { dataset: Dataset }) {
  if (dataset.can_download || !dataset.files.length) return null;
  return (
    <p>
      <a href="#get-data">How to get the data</a>
    </p>
  );
}

/** Who may use the data and on what terms. Access and licence come from one record, so they never disagree. */
export function AccessTab({ dataset, signs }: { dataset: Dataset; signs: Signpost[] }) {
  const meta = dataset.metadata;
  const level = meta.access_level ? ACCESS[meta.access_level] : null;
  return (
    <>
      <h2 className="visually-hidden">Access and licence</h2>
      {level ? (
        <>
          <h3>Access: {level.word}</h3>
          <p>{level.who}</p>
        </>
      ) : null}
      {meta.access_conditions ? <p>The owner asks: {meta.access_conditions}</p> : null}
      <GetData dataset={dataset} />
      <Embargo dataset={dataset} />
      <Licence dataset={dataset} signs={signs} />
      <Contact contact={meta.contact} />
    </>
  );
}
