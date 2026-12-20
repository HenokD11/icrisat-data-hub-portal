/** What a curator reads before deciding: who sent what, the answers that matter, the data's checks. */
import { Link } from "react-router";
import { DataTab } from "../dataset/data-tab";
import { DictionaryTab } from "../dataset/dictionary-tab";
import { Overview } from "../dataset/overview";
import { AccessStamp, StatusStamp } from "../dataset/stamps";
import { ACCESS, type Dataset, day } from "../dataset/words";
import type { Shelf } from "../server/api/dataset.server";
import { QualityReport } from "../workspace/quality";

/** Personal data is the answer a curator must check, so anything but a plain "no" stands out. */
function PersonalData({ dataset }: { dataset: Dataset }) {
  const pd = dataset.metadata.personal_data;
  if (pd?.answer === "no") return null;
  return (
    <div className="needs-you">
      <h2 className="needs-you-h">Check the personal data</h2>
      <p>{pd ? `The owner says it contains personal data. Consent covers: ${pd.consent_scope || "not stated"}.` : "The owner hasn't answered the personal data question."}</p>
    </div>
  );
}

function Level({ dataset }: { dataset: Dataset }) {
  const level = dataset.metadata.access_level;
  if (!level) return <>Not set.</>;
  return (
    <>
      <AccessStamp level={level} /> {ACCESS[level].who}
    </>
  );
}

function Answers({ dataset }: { dataset: Dataset }) {
  const earlier = dataset.released.filter((version) => version !== dataset.version);
  return (
    <dl className="facts">
      {dataset.metadata.personal_data?.answer === "no" ? (
        <>
          <dt>Personal data</dt>
          <dd>The owner says it has no personal data.</dd>
        </>
      ) : null}
      <dt>Access</dt>
      <dd>
        <Level dataset={dataset} />
      </dd>
      <dt>Earlier releases</dt>
      <dd>{earlier.length ? earlier.join(", ") : "None, this is the first."}</dd>
    </dl>
  );
}

function Checks({ dataset, shelf }: { dataset: Dataset; shelf: Shelf }) {
  const files = shelf === "denied" ? [] : shelf.files.filter((file) => file.tables.length);
  return (
    <section aria-labelledby="checks-h">
      <h2 id="checks-h">Things to check</h2>
      {files.length ? files.map((file) => <QualityReport key={file.name} datasetId={dataset.id} file={file.name} />) : <p className="muted">No tables to check.</p>}
    </section>
  );
}

/** "waiting since" only while it waits; a published version says when it went out. */
function when(dataset: Dataset): string {
  if (!dataset.status_at) return "";
  if (dataset.status === "submitted") return ` · waiting since ${day(dataset.status_at)}`;
  return dataset.status === "published" ? ` · published ${day(dataset.status_at)}` : "";
}

export function ReviewHeader({ dataset }: { dataset: Dataset }) {
  const title = dataset.metadata.title ?? "Untitled dataset";
  return (
    <div className="review-head">
      <nav aria-label="Breadcrumb" className="breadcrumbs">
        <ol>
          <li>
            <Link to="/review">Review queue</Link>
          </li>
          <li aria-current="page">{title}</li>
        </ol>
      </nav>
      <h1>{title}</h1>
      <p className="badges">
        <StatusStamp status={dataset.status} />
      </p>
      <p className="muted">
        Version {dataset.version} · from {dataset.owner_name ?? "unknown"}
        {when(dataset)}
      </p>
      <p className="review-jump">
        <a href="#decide-h">Go to your decision</a>
      </p>
    </div>
  );
}

export function Reading({ dataset, shelf }: { dataset: Dataset; shelf: Shelf }) {
  return (
    <>
      <PersonalData dataset={dataset} />
      <Answers dataset={dataset} />
      <Checks dataset={dataset} shelf={shelf} />
      <section aria-labelledby="data-h" className="review-data">
        <h2 id="data-h">The data</h2>
        <DataTab dataset={dataset} shelf={shelf} />
      </section>
      <section aria-labelledby="about-h">
        <h2 id="about-h">About the data</h2>
        <Overview dataset={dataset} />
      </section>
      <section aria-labelledby="dictionary-h">
        <h2 id="dictionary-h">Data dictionary</h2>
        <DictionaryTab shelf={shelf} />
      </section>
    </>
  );
}
