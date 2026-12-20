import { useState } from "react";
import { useHydrated } from "../components/form";
import { bibtex, ris, textFile } from "./cite";
import { AccessStamp, StatusStamp } from "./stamps";
import { type Dataset, day, embargoWord } from "./words";

function Badges({ dataset }: { dataset: Dataset }) {
  const level = dataset.metadata.access_level;
  const embargo = embargoWord(dataset);
  return (
    <ul className="badges" aria-label="Status">
      {level ? (
        <li>
          <AccessStamp level={level} />
        </li>
      ) : null}
      {embargo ? <li className="badge access embargoed">{embargo}</li> : null}
      {/* Visitors only ever see published pages: the stamp speaks only when the version is something else. */}
      {dataset.status === "published" ? null : (
        <li>
          <StatusStamp status={dataset.status} />
        </li>
      )}
      <li className="badge version">Version {dataset.version}</li>
    </ul>
  );
}

/** Copy, BibTeX and RIS beside the citation, as Zenodo and Dataverse offer; the downloads work without JavaScript. */
function CiteTools({ dataset }: { dataset: Dataset }) {
  const hydrated = useHydrated(); // the clipboard needs the browser
  const [copied, setCopied] = useState(false);
  const name = `dataset-${dataset.id.slice(0, 8)}-v${dataset.version}`;
  return (
    <p className="cite-tools">
      <button
        type="button"
        className="link-button"
        disabled={!hydrated}
        onClick={() =>
          void navigator.clipboard.writeText(dataset.citation).then(() => {
            setCopied(true);
          })
        }
      >
        {copied ? "Copied" : "Copy citation"}
      </button>
      <span role="status" className="visually-hidden">
        {copied ? "Citation copied" : null}
      </span>
      <a href={textFile("application/x-bibtex", bibtex(dataset))} download={`${name}.bib`}>
        BibTeX
      </a>
      <a href={textFile("application/x-research-info-systems", ris(dataset))} download={`${name}.ris`}>
        RIS
      </a>
    </p>
  );
}

/** Title, badges, dates and the citation: what a reader needs before deciding to use the data. */
export function DatasetHeader({ dataset }: { dataset: Dataset }) {
  return (
    <header className="record-head">
      <h1>{dataset.metadata.title ?? "Untitled dataset"}</h1>
      <Badges dataset={dataset} />
      <p className="muted">
        Last updated {day(dataset.updated_at)}
        {dataset.owner_name ? ` · Shared by ${dataset.owner_name}` : null}
      </p>
      <h2 className="cite-h">Cite as</h2>
      <p className="citation">{dataset.citation}</p>
      <CiteTools dataset={dataset} />
    </header>
  );
}
