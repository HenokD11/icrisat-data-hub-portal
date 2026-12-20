import { Link, data } from "react-router";
import { NotFoundHere, Record } from "../dataset/record";
import { Withdrawn } from "../dataset/withdrawn";
import type { Dataset } from "../dataset/words";
import { isUuid, isVersion } from "../lib/ids";
import { forTab, readRecord } from "../server/api/dataset.server";
import type { Route } from "./+types/dataset-version";

export async function loader({ request, params }: Route.LoaderArgs) {
  if (!isUuid(params.id) || !isVersion(params.number)) return data(null, { status: 404 });
  const read = await readRecord(request, `/datasets/${params.id}/versions/${params.number}`);
  if (!read) return data(null, { status: 404 });
  const { dataset } = read;
  return { dataset, signs: [], ...(await forTab(request, dataset, new URL(request.url).searchParams)) };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: loaderData ? `${loaderData.dataset.metadata.title ?? "Untitled dataset"}, version ${loaderData.dataset.version} · ICRISAT Data Hub` : "Version not found · ICRISAT Data Hub" },
];

function VersionNote({ dataset }: { dataset: Dataset }) {
  const newest = dataset.released[0];
  return (
    <section className="next-step" aria-label="This version">
      <h2>Version {dataset.version}</h2>
      <p>
        {newest && newest !== dataset.version ? `A newer version, ${newest}, is available. ` : null}
        {dataset.can_download ? (
          "Its files and data are below."
        ) : (
          <>
            To get the data, sign in or ask for access on <Link to={`/datasets/${dataset.id}`}>the dataset&apos;s main page</Link>.
          </>
        )}
      </p>
    </section>
  );
}

export default function DatasetVersionPage({ loaderData }: Route.ComponentProps) {
  if (!loaderData) return <NotFoundHere what="Version" />;
  if (loaderData.dataset.status === "withdrawn") return <Withdrawn dataset={loaderData.dataset} />;
  return <Record shown={loaderData} top={<VersionNote dataset={loaderData.dataset} />} />;
}
