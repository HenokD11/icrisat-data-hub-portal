import { Breadcrumbs } from "./record";
import { StatusStamp } from "./stamps";
import { type Dataset, day } from "./words";

/** A tombstone (screen 12): the record stays citable, the files are gone. */
export function Withdrawn({ dataset }: { dataset: Dataset }) {
  return (
    <>
      <Breadcrumbs dataset={dataset} />
      <h1>This dataset was withdrawn</h1>
      <p className="badges">
        <StatusStamp status="withdrawn" />
      </p>
      <p className="lead">{dataset.metadata.title}</p>
      <p>
        {dataset.status_at ? `Withdrawn on ${day(dataset.status_at)}. ` : null}
        Its files are no longer available.
      </p>
      {dataset.status_reason ? (
        <>
          <h2 className="cite-h">Reason</h2>
          <p>{dataset.status_reason}</p>
        </>
      ) : null}
      <h2 className="cite-h">Cite as</h2>
      <p className="citation">{dataset.citation}</p>
    </>
  );
}
