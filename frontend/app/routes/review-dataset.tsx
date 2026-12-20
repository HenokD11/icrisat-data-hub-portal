import { redirect } from "react-router";
import { text } from "../components/form";
import type { Dataset } from "../dataset/words";
import { isUuid } from "../lib/ids";
import { reviewsCategory, reviewsOf } from "../lib/reviews";
import { Decide, decide } from "../review/decide";
import { ReviewHeader, Reading } from "../review/review-page";
import { Latest, MessageForm, Thread, sendMessage } from "../review/thread";
import { withdraw } from "../review/withdraw";
import { forTab } from "../server/api/dataset.server";
import { reviewThread, signedIn, visibleDataset } from "../server/api/workspace.server";
import type { Route } from "./+types/review-dataset";

export async function loader({ request, params }: Route.LoaderArgs) {
  const me = await signedIn(request);
  if (!isUuid(params.id)) throw new Response(null, { status: 404 });
  // The thread comes first: it lets in only the owner and reviewers, so no one else sees the rest.
  const messages = await reviewThread(request, params.id);
  const dataset: Dataset = await visibleDataset(request, params.id);
  // An owner who doesn't review it talks to the curator from their own page, without review buttons.
  if (!reviewsCategory(reviewsOf(me.access), dataset.metadata.category_id)) throw redirect(`/workspace/datasets/${params.id}/messages`);
  // The data tab's shelf also carries the dictionary; its table picker keeps its place in the URL.
  const search = new URL(request.url).searchParams;
  search.set("tab", "data");
  const { shelf } = await forTab(request, dataset, search);
  return { dataset, messages, shelf: shelf ?? "denied", me: me.id };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `Review: ${loaderData.dataset.metadata.title ?? "Dataset"} · ICRISAT Data Hub` }];

export async function clientAction({ request, params }: Route.ClientActionArgs) {
  const form = await request.formData();
  const act = { message: sendMessage, withdraw }[text(form, "intent")] ?? decide;
  return act(form, params.id);
}

export default function ReviewDataset({ loaderData, actionData }: Route.ComponentProps) {
  const { dataset, messages, shelf, me } = loaderData;
  return (
    <div className="review">
      <ReviewHeader dataset={dataset} />
      <div className="review-side">
        <Decide dataset={dataset} result={actionData} />
        <Latest messages={messages} />
      </div>
      <div className="review-body">
        <Reading dataset={dataset} shelf={shelf} />
        <section aria-labelledby="messages-h">
          <h2 id="messages-h">Messages with the owner</h2>
          <Thread messages={messages} me={me} empty="The owner hasn't written yet." />
          <MessageForm
            count={messages.length}
            result={actionData?.intent === "message" ? actionData : undefined}
            label="Message to the owner"
            hint="The dataset's owner reads it on their Messages page."
            quiet
          />
        </section>
      </div>
    </div>
  );
}
