import { Link, redirect } from "react-router";
import type { CategoryOut } from "../lib/api-types";
import { PlantedArt } from "../components/empty-art";
import { isUuid } from "../lib/ids";
import { apiGet } from "../server/api/client.server";
import { signedIn, visibleDataset } from "../server/api/workspace.server";
import type { Route } from "./+types/workspace-submitted";

export async function loader({ request, params }: Route.LoaderArgs) {
  await signedIn(request);
  if (!isUuid(params.id)) throw new Response(null, { status: 404 });
  const [dataset, categories] = await Promise.all([visibleDataset(request, params.id), apiGet<CategoryOut[]>(request, "/categories")]);
  // Opened later (a reload, a bookmark), the dataset may have moved on: Messages shows where it is and why.
  if (dataset.status !== "submitted") throw redirect(`/workspace/datasets/${dataset.id}/messages`);
  const category = categories.find((c) => c.id === dataset.metadata.category_id)?.name;
  return { id: dataset.id, title: dataset.metadata.title ?? "Your dataset", category };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `Sent for review: ${loaderData.title} · ICRISAT Data Hub` }];

/** Where the dataset is now: sent, with the curator, then one of two endings. */
function Progress() {
  return (
    <ol className="progress" aria-label="Where it is now">
      <li className="done">
        <span className="step-number" aria-hidden="true">✓</span>
        <span>Sent</span>
      </li>
      <li aria-current="step">
        <span className="step-number" aria-hidden="true">2</span>
        <span>
          The curator reviews it <span className="visually-hidden">(now)</span>
        </span>
      </li>
      <li>
        <span className="step-number" aria-hidden="true">3</span>
        <span>Published, or returned to you with a reason</span>
      </li>
    </ol>
  );
}

export default function Submitted({ loaderData }: Route.ComponentProps) {
  const { id, title, category } = loaderData;
  return (
    <div className="narrow submitted">
      <div className="submitted-head">
        <PlantedArt />
        <h1>Sent for review</h1>
      </div>
      <p className="form-success" role="status">
        <strong>{title}</strong> is with a curator{category ? <> for <strong>{category}</strong></> : null}. Nothing is
        published until they approve it.
      </p>
      <Progress />
      <h2>While you wait</h2>
      <ul>
        <li>The decision shows in My datasets: published, or changes requested with the curator&rsquo;s reason.</li>
        <li>While it&rsquo;s in review you can&rsquo;t edit it. If the curator asks for changes, you can edit it and send it again.</li>
        <li>
          Questions for the curator? <Link to={`/workspace/datasets/${id}/messages`}>Write in Messages</Link>.
        </li>
        <li>
          <Link to={`/datasets/${id}`}>View the dataset page</Link>: it isn&rsquo;t public yet.
        </li>
      </ul>
      <p className="submitted-next">
        <Link to="/workspace" className="primary">
          Go to My datasets
        </Link>
        <Link to="/workspace/new">Start another dataset</Link>
      </p>
    </div>
  );
}
