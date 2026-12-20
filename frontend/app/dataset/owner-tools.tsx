import { Link, useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "../root";
import type { Dataset } from "./words";

/** For the owner only: the workspace pages for this dataset, so they need not go looking for them. */
export function OwnerTools({ dataset }: { dataset: Dataset }) {
  const id = useRouteLoaderData<typeof rootLoader>("root")?.user?.id;
  if (!id || id !== dataset.owner_id) return null;
  const base = `/workspace/datasets/${dataset.id}`;
  return (
    <section className="about-panel side-tools" aria-labelledby="owner-h">
      <h2 id="owner-h">You own this dataset</h2>
      <ul className="plain">
        <li>
          <Link to={`${base}/sharing`}>Manage sharing</Link>
        </li>
        <li>
          <Link to={`${base}/messages`}>Messages</Link>
        </li>
        <li>
          <Link to="/workspace">Start a new version</Link> in your workspace
        </li>
      </ul>
    </section>
  );
}
