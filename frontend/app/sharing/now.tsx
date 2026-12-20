import { Link } from "react-router";
import { AccessStamp } from "../dataset/stamps";
import { ACCESS, type Dataset, embargoWord } from "../dataset/words";
import type { GrantOut, RequestOut } from "../lib/api-types";

const count = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

function Level({ dataset }: { dataset: Dataset }) {
  const level = dataset.metadata.access_level;
  if (!level) return <>Not set yet.</>;
  return (
    <>
      <AccessStamp level={level} /> {ACCESS[level].who}
    </>
  );
}

function Waiting({ n }: { n: number }) {
  if (!n) return <>None waiting.</>;
  return <a href="#requests-h">{count(n, "request waits", "requests wait")} for you</a>;
}

type Props = { dataset: Dataset; requests: RequestOut[]; grants: GrantOut[] };

/** Who can get the data right now, in one place, before the parts that change it. */
export function Now({ dataset, requests, grants }: Props) {
  const conditions = dataset.metadata.access_conditions;
  return (
    <section aria-labelledby="now-h">
      <h2 id="now-h">Who can get the data now</h2>
      <dl className="facts">
        <dt>Access level</dt>
        <dd>
          <Level dataset={dataset} />
        </dd>
        {conditions ? (
          <>
            <dt>Conditions</dt>
            <dd>{conditions}</dd>
          </>
        ) : null}
        <dt>Also given access</dt>
        <dd>{grants.length ? count(grants.length, "person or domain", "people or domains") : "No one."}</dd>
        <dt>Embargo</dt>
        <dd>{embargoWord(dataset) ?? "None. The files follow the access level."}</dd>
        <dt>Requests</dt>
        <dd>
          <Waiting n={requests.filter((r) => r.status === "pending").length} />
        </dd>
      </dl>
      <p className="muted">
        The access level belongs to a version. To change it, <Link to="/workspace">start a new version from My datasets</Link>.
      </p>
    </section>
  );
}
