import type { ReactNode } from "react";
import { Link } from "react-router";
import { ActionMenu } from "../components/action-menu";
import { BrowserForm } from "../components/form";
import { AccessStamp } from "../dataset/stamps";
import { type Dataset, day } from "../dataset/words";
import { MISSING } from "./missing";

export type VersionResult = { id: string; fields: Record<string, string>; message?: string } | undefined;

const when = (iso: string | null) => (iso ? ` on ${day(iso)}` : "");
const titleOf = (dataset: Dataset) => dataset.metadata.title ?? "Untitled dataset";
const editHref = (dataset: Dataset) => `/workspace/datasets/${dataset.id}/edit?step=1`;

const REQUIRED = Object.keys(MISSING).length;

/** A draft's progress as a bar and words, and when it was last touched, so two "Untitled dataset" drafts differ. */
function Progress({ dataset }: { dataset: Dataset }) {
  const done = Math.max(0, REQUIRED - dataset.missing.length);
  return (
    <div className="draft-progress">
      <progress max={REQUIRED} value={done} aria-hidden="true" />
      <span>
        {done === REQUIRED ? "Ready to submit" : `${String(done)} of ${String(REQUIRED)} required details`} · Last edited{" "}
        {edited(dataset.updated_at)}
      </span>
    </div>
  );
}

// The time too: two drafts started the same day still read differently.
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
const edited = (iso: string) => `${day(iso)}, ${TIME.format(new Date(iso))} UTC`;

/** What the dataset waits for, in one or two sentences. */
function Waits({ dataset }: { dataset: Dataset }) {
  const released = dataset.released[0];
  const lines: Record<Dataset["status"], ReactNode> = {
    returned: <>A curator asked for changes{when(dataset.status_at)}: <q>{dataset.status_reason}</q></>,
    draft: released ? <>Version {released} stays public until this one is approved.</> : null, // the bar says what is missing
    submitted: <>Waiting for a curator{dataset.status_at ? ` since ${day(dataset.status_at)}` : ""}</>,
    published: <>Published{dataset.status_at ? ` ${day(dataset.status_at)}` : ""}</>,
    withdrawn: <>Withdrawn{when(dataset.status_at)}: <q>{dataset.status_reason}</q></>,
  };
  return lines[dataset.status] ? <p className="waits">{lines[dataset.status]}</p> : null;
}

function Badges({ dataset }: { dataset: Dataset }) {
  const level = dataset.metadata.access_level;
  return (
    <span className="row-badges">
      {level ? <AccessStamp level={level} /> : null}
      {/* Every first release is 1.0: the badge speaks only once there is more than one. */}
      {dataset.version === "1.0" ? null : <span className="badge version">Version {dataset.version}</span>}
    </span>
  );
}

function Title({ dataset }: { dataset: Dataset }) {
  const editable = dataset.status === "draft" || dataset.status === "returned";
  return (
    <h3>
      <Link to={editable ? editHref(dataset) : `/datasets/${dataset.id}`}>{titleOf(dataset)}</Link>
    </h3>
  );
}

const Links = ({ dataset }: { dataset: Dataset }) => (
  <>
    <Link to={`/workspace/datasets/${dataset.id}/messages`} className="menu-item icon-message">
      Messages
    </Link>
    <Link to={`/workspace/datasets/${dataset.id}/sharing`} className="menu-item icon-share">
      Sharing
    </Link>
  </>
);

/** A dataset that needs its owner (changes requested, or a draft): a full card with one primary button. */
export function NeedsYou({ dataset }: { dataset: Dataset }) {
  return (
    <li className={`needs-you ${dataset.status}`}>
      <Title dataset={dataset} />
      {/* The card keeps its one action; Messages and Sharing wait in the same "⋯" menu as every row. */}
      <ActionMenu label={`More for ${titleOf(dataset)}`}>
        <Links dataset={dataset} />
      </ActionMenu>
      <Badges dataset={dataset} />
      {dataset.status === "draft" ? <Progress dataset={dataset} /> : null}
      <Waits dataset={dataset} />
      <p className="row-links">
        <Link to={editHref(dataset)} className="primary">
          {dataset.status === "returned" ? "Edit and send again" : "Continue editing"}
        </Link>
      </p>
    </li>
  );
}

function NewVersion({ dataset, result }: { dataset: Dataset; result: VersionResult }) {
  return (
    <BrowserForm result={result?.id === dataset.id ? result : undefined} legend={`New version of ${titleOf(dataset)}`} submit={["Start a new version", "Starting…"]} needs="Starting a new version" quiet="menu">
      {() => <input type="hidden" name="dataset" value={dataset.id} />}
    </BrowserForm>
  );
}

/** The row's less frequent actions, behind "⋯". */
function RowMenu({ dataset, result }: { dataset: Dataset; result: VersionResult }) {
  // A failed "new version" keeps the menu open, so its message stays in view.
  return (
    <ActionMenu label={`More for ${titleOf(dataset)}`} open={result?.id === dataset.id}>
      <Links dataset={dataset} />
      {dataset.status === "published" ? <NewVersion dataset={dataset} result={result} /> : null}
    </ActionMenu>
  );
}

/** Any other dataset: one compact row, its status in words and the rest behind "⋯". */
export function DatasetRow({ dataset, result }: { dataset: Dataset; result: VersionResult }) {
  return (
    <li className="dataset-row">
      <div className="row-main">
        <Title dataset={dataset} />
        <Waits dataset={dataset} />
      </div>
      <Badges dataset={dataset} />
      <RowMenu dataset={dataset} result={result} />
    </li>
  );
}
