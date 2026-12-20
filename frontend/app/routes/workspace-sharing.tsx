import { Link } from "react-router";
import type { GrantOut, RequestOut } from "../lib/api-types";
import { ApiError } from "../lib/errors";
import { isUuid } from "../lib/ids";
import { share } from "../sharing/actions";
import { EmbargoPart } from "../sharing/embargo";
import { Now } from "../sharing/now";
import { Grants } from "../sharing/grants";
import { Requests } from "../sharing/requests";
import { apiGet } from "../server/api/client.server";
import { signedIn, visibleDataset } from "../server/api/workspace.server";
import type { Route } from "./+types/workspace-sharing";

/** Requests and grants are for the owner and reviewers; anyone else gets a 404, never a 403. */
async function stewardsOnly<T>(request: Request, path: string): Promise<T> {
  try {
    return await apiGet<T>(request, path);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) throw new Response(null, { status: 404 });
    throw error;
  }
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

export async function loader({ request, params }: Route.LoaderArgs) {
  await signedIn(request);
  if (!isUuid(params.id)) throw new Response(null, { status: 404 });
  const [dataset, requests, grants] = await Promise.all([
    visibleDataset(request, params.id),
    stewardsOnly<RequestOut[]>(request, `/datasets/${params.id}/access-requests`),
    stewardsOnly<GrantOut[]>(request, `/datasets/${params.id}/grants`),
  ]);
  const now = new Date();
  const tomorrow = iso(new Date(now.getTime() + 86_400_000));
  const inAYear = iso(new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), now.getUTCDate())));
  return { dataset, requests, grants, tomorrow, inAYear };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `Sharing: ${loaderData.dataset.metadata.title ?? "Dataset"} · ICRISAT Data Hub` }];

export async function clientAction({ request, params }: Route.ClientActionArgs) {
  return share(await request.formData(), params.id);
}

export default function Sharing({ loaderData, actionData }: Route.ComponentProps) {
  const { dataset, requests, grants, tomorrow, inAYear } = loaderData;
  const title = dataset.metadata.title ?? "Untitled dataset";
  return (
    <div className="sharing">
      <nav aria-label="Breadcrumb" className="breadcrumbs">
        <ol>
          <li>
            <Link to="/workspace">My datasets</Link>
          </li>
          <li>
            <Link to={`/datasets/${dataset.id}`}>{title}</Link>
          </li>
          <li aria-current="page">Sharing</li>
        </ol>
      </nav>
      <h1>Sharing</h1>
      <p className="lead">{title}</p>
      <Now dataset={dataset} requests={requests} grants={grants} />
      <Requests requests={requests} result={actionData} tomorrow={tomorrow} inAYear={inAYear} />
      <Grants grants={grants} result={actionData} tomorrow={tomorrow} inAYear={inAYear} />
      <EmbargoPart dataset={dataset} result={actionData} tomorrow={tomorrow} />
    </div>
  );
}
