/** One page of search hits (screen 1): title, badges, summary, formats, and the facts a reader scans. */
import { Link } from "react-router";
import { AccessStamp, StatusStamp } from "../dataset/stamps";
import { type Dataset, day, embargoWord } from "../dataset/words";
import type { Hit } from "../lib/api-types";
import type { Names } from "../server/api/search.server";
import { formats, summary } from "./row";
import { pieces } from "./snippet";

function Snippet({ text }: { text: string }) {
  return (
    <p className="snippet">
      {pieces(text).map((piece, i) => (piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text))}
    </p>
  );
}

/** Withdrawn shows as a word; published is the norm, so it isn't repeated on every row. */
function Badges({ dataset }: { dataset: Dataset }) {
  const level = dataset.metadata.access_level;
  const embargo = embargoWord(dataset);
  return (
    <ul className="badges" aria-label="Status">
      {dataset.status === "published" ? null : (
        <li>
          <StatusStamp status={dataset.status} />
        </li>
      )}
      {level ? (
        <li>
          <AccessStamp level={level} />
        </li>
      ) : null}
      {embargo ? <li className="badge access embargoed">{embargo}</li> : null}
    </ul>
  );
}

/** "CSV", "XLSX", "Link": what the data comes as, as badges (screen 1). */
function Formats({ dataset }: { dataset: Dataset }) {
  const kinds = formats(
    dataset.files.map((file) => file.name),
    dataset.links.length,
  );
  if (!kinds.length) return null;
  return (
    <ul className="badges" aria-label="Formats">
      {kinds.map((kind) => (
        <li key={kind} className="badge format">
          {kind}
        </li>
      ))}
    </ul>
  );
}

/** The matched words in context, or else the description's opening. */
function About({ hit }: { hit: Hit }) {
  if (hit.snippet) return <Snippet text={hit.snippet} />;
  const text = summary(hit.dataset.metadata.description);
  return text ? <p className="snippet">{text}</p> : null;
}

/** Organisation, updated and files: columns on a wide screen, labelled lines on a phone. */
function Facts({ dataset, names }: { dataset: Dataset; names: Names }) {
  const count = dataset.files.length + dataset.links.length;
  return (
    <dl className="result-facts">
      <div>
        <dt>Organisation</dt>
        <dd>{names.organisation[dataset.organisation_id] ?? "Unknown organisation"}</dd>
      </div>
      <div>
        <dt>Last updated</dt>
        <dd>{day(dataset.updated_at)}</dd>
      </div>
      <div className="num">
        <dt>Files</dt>
        <dd>{count}</dd>
      </div>
    </dl>
  );
}

function Result({ hit, names }: { hit: Hit; names: Names }) {
  const { dataset } = hit;
  return (
    <li className="result">
      <div>
        <h3>
          <Link to={`/datasets/${dataset.id}`}>{dataset.metadata.title ?? "Untitled dataset"}</Link>
        </h3>
        <div className="result-tags">
          <Badges dataset={dataset} />
          <Formats dataset={dataset} />
        </div>
        <About hit={hit} />
        {hit.matched.length ? <p className="muted">Found in {hit.matched.join(", ")}</p> : null}
      </div>
      <Facts dataset={dataset} names={names} />
    </li>
  );
}

/** A timetable of results (DESIGN.md): the column heads show only where the facts sit in columns. */
export function Results({ hits, names }: { hits: Hit[]; names: Names }) {
  return (
    <div className="results-table">
      <div className="results-head" aria-hidden="true">
        <span>Dataset</span>
        <span>Organisation</span>
        <span>Last updated</span>
        <span className="num">Files</span>
      </div>
      <ol className="plain results">
        {hits.map((hit) => (
          <Result key={hit.dataset.id} hit={hit} names={names} />
        ))}
      </ol>
    </div>
  );
}
