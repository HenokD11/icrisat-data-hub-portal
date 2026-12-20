import { attempt, text } from "../components/form";
import type { DatasetOut } from "../lib/api-types";
import { apiPost } from "../lib/browser-api";
import { isUuid } from "../lib/ids";
import { apiGet } from "../server/api/client.server";
import { signedIn } from "../server/api/workspace.server";
import { Link, redirect } from "react-router";
import type { VersionResult } from "../workspace/dataset-row";
import { MyDatasets, Summary } from "../workspace/my-datasets";
import type { Route } from "./+types/workspace";

export const meta: Route.MetaFunction = () => [{ title: "My datasets · ICRISAT Data Hub" }];

export async function loader({ request }: Route.LoaderArgs) {
  await signedIn(request);
  return { mine: await apiGet<DatasetOut[]>(request, "/datasets") };
}

/** "Start a new version": a draft copied from the published one, opened for editing. */
export async function clientAction({ request }: Route.ClientActionArgs): Promise<VersionResult | Response> {
  const id = text(await request.formData(), "dataset");
  if (!isUuid(id)) return { id, fields: {}, message: "This address is not a dataset." };
  const problem = await attempt(() => apiPost(`/datasets/${id}/versions`));
  if (problem) return { id, fields: {}, message: problem };
  return redirect(`/workspace/datasets/${id}/edit?step=1`);
}

export default function Workspace({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div>
      {/* The summary belongs to the title, so on phones the button comes after both. */}
      <div className="page-head">
        <div>
          <h1>My datasets</h1>
          <Summary mine={loaderData.mine} />
        </div>
        {/* The empty list has its own "Start a dataset", so the page keeps one. */}
        {loaderData.mine.length ? (
          <Link to="/workspace/new" className="primary">
            <span className="start-plus" aria-hidden="true" /> Start a dataset
          </Link>
        ) : null}
      </div>
      <MyDatasets mine={loaderData.mine} result={actionData} />
    </div>
  );
}
