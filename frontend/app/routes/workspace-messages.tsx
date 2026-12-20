import { Link } from "react-router";
import { StatusStamp } from "../dataset/stamps";
import type { Dataset } from "../dataset/words";
import { isUuid } from "../lib/ids";
import { MessageForm, Thread, sendMessage } from "../review/thread";
import { reviewThread, signedIn, visibleDataset } from "../server/api/workspace.server";
import { CuratorNote } from "../workspace/step-nav";
import type { Route } from "./+types/workspace-messages";

export async function loader({ request, params }: Route.LoaderArgs) {
  const me = await signedIn(request);
  if (!isUuid(params.id)) throw new Response(null, { status: 404 });
  const [dataset, messages] = await Promise.all([visibleDataset(request, params.id), reviewThread(request, params.id)]);
  return { dataset, messages, me: me.id };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `Messages: ${loaderData.dataset.metadata.title ?? "Dataset"} · ICRISAT Data Hub` }];

export async function clientAction({ request, params }: Route.ClientActionArgs) {
  return sendMessage(await request.formData(), params.id);
}

/** Where the dataset itself is: its editor while the owner can still change it, otherwise its page. */
function DatasetLink({ dataset }: { dataset: Dataset }) {
  return ["draft", "returned"].includes(dataset.status) ? (
    <Link to={`/workspace/datasets/${dataset.id}/edit`}>Edit dataset</Link>
  ) : (
    <Link to={`/datasets/${dataset.id}`}>View dataset page</Link>
  );
}

export default function Messages({ loaderData, actionData }: Route.ComponentProps) {
  const { dataset, messages, me } = loaderData;
  const title = dataset.metadata.title ?? "Untitled dataset";
  return (
    <div className="narrow messages">
      <nav aria-label="Breadcrumb" className="breadcrumbs">
        <ol>
          <li><Link to="/workspace">My datasets</Link></li>
          <li>{title}</li>
          <li aria-current="page">Messages</li>
        </ol>
      </nav>
      <h1>Messages</h1>
      <p className="badges">
        <StatusStamp status={dataset.status} />
        {/* Every first release is 1.0: the version speaks only once there is more than one. */}
        {dataset.version === "1.0" ? null : <span className="muted">Version {dataset.version}</span>}
        <DatasetLink dataset={dataset} />
      </p>
      <CuratorNote dataset={dataset}>
        <Link to={`/workspace/datasets/${dataset.id}/edit`}>Edit and send again</Link>
      </CuratorNote>
      <Thread messages={messages} me={me} empty="Write to the curator who reviews this dataset." />
      <section aria-labelledby="write-h" className="write">
        <h2 id="write-h">Write to the curator</h2>
        <MessageForm
          count={messages.length}
          result={actionData}
          label="Message"
          hint="The curator for this dataset's category reads it. You can also reply after a decision."
        />
      </section>
    </div>
  );
}
