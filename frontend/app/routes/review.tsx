import { EmptyState } from "../components/empty-art";
import { Link } from "react-router";
import type { DatasetOut } from "../lib/api-types";
import { day } from "../dataset/words";
import { queueLine, waited } from "../review/queue";
import { apiGet } from "../server/api/client.server";
import { signedIn } from "../server/api/workspace.server";
import type { Route } from "./+types/review";

export const meta: Route.MetaFunction = () => [{ title: "Review queue · ICRISAT Data Hub" }];

/** The API lists only what this user reviews, oldest first; for anyone else it is empty. */
export async function loader({ request }: Route.LoaderArgs) {
  await signedIn(request);
  return { queue: await apiGet<DatasetOut[]>(request, "/review-queue"), now: new Date().toISOString() };
}

function Row({ dataset, now }: { dataset: DatasetOut; now: string }) {
  return (
    <li className="dataset-row">
      <div>
        <h2>
          <Link to={`/review/${dataset.id}`}>{dataset.metadata.title ?? "Untitled dataset"}</Link>
        </h2>
        <p className="waits">
          Version {dataset.version} · from {dataset.owner_name ?? "unknown"}
          {dataset.status_at ? ` · waiting since ${day(dataset.status_at)} (${waited(dataset.status_at, now)})` : null}
        </p>
      </div>
    </li>
  );
}

export default function Review({ loaderData }: Route.ComponentProps) {
  const { queue, now } = loaderData;
  return (
    <div className="review-queue">
      <h1>Review queue</h1>
      {queue.length ? (
        <>
          <p className="my-summary">{queueLine(queue.map((d) => d.status_at), now)}</p>
          <ol className="plain dataset-rows">
            {queue.map((dataset) => (
              <Row key={dataset.id} dataset={dataset} now={now} />
            ))}
          </ol>
        </>
      ) : (
        <EmptyState kind="sprout">
          <p>Nothing is waiting for review.</p>
          <p className="muted">New submissions in your categories show up here, oldest first.</p>
        </EmptyState>
      )}
    </div>
  );
}
