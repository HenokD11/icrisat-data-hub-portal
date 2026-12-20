import { Link } from "react-router";
import type { Diff } from "../lib/api-types";
import type { Change } from "../server/api/dataset.server";
import { type Dataset, fieldName } from "./words";

function files(diff: Diff): string[] {
  const { added, removed, changed } = diff.files;
  return [
    added.length ? `Files added: ${added.join(", ")}` : "",
    removed.length ? `Files removed: ${removed.join(", ")}` : "",
    changed.length ? `Files changed: ${changed.join(", ")}` : "",
  ].filter(Boolean);
}

/** What changed, by name only: the record's values are on each version's page. */
function What({ diff }: { diff: Diff }) {
  const lines = [
    diff.metadata.length ? `Changed: ${diff.metadata.map((change) => fieldName(change.field)).join(", ")}` : "",
    ...files(diff),
    diff.looser_access ? "Access became less restricted." : "",
  ].filter(Boolean);
  return (
    <ul className="plain muted">
      {(lines.length ? lines : ["No changes."]).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** Every released version, newest first, each citable at its own address. */
export function VersionsTab({ dataset, changes }: { dataset: Dataset; changes: Change[] }) {
  if (!dataset.released.length) return <p>No version has been released yet.</p>;
  return (
    <>
      <h2 className="visually-hidden">Versions</h2>
      <ol className="versions" reversed>
        {dataset.released.map((label) => {
          const diff = changes.find((change) => change.after === label)?.diff;
          return (
            <li key={label}>
              <Link to={`/datasets/${dataset.id}/versions/${label}`}>Version {label}</Link>
              {label === dataset.version ? " (this page)" : null}
              {diff ? <What diff={diff} /> : null}
            </li>
          );
        })}
      </ol>
      {dataset.released.length === 1 ? <p className="no-results">This is the only version so far.</p> : null}
    </>
  );
}
