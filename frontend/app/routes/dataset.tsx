import { data } from "react-router";
import { NextStep } from "../dataset/next-step";
import { OwnerTools } from "../dataset/owner-tools";
import { ReviewLink } from "../dataset/review-link";
import { NotFoundHere, Record, useSignedIn } from "../dataset/record";
import { requestAccess } from "../dataset/request-access";
import { Withdrawn } from "../dataset/withdrawn";
import { isUuid } from "../lib/ids";
import { prefersMarkdown, signposts } from "../lib/signposts";
import { apiForward, apiGet } from "../server/api/client.server";
import { forTab, readRecord } from "../server/api/dataset.server";
import type { Route } from "./+types/dataset";

// docs/PORTAL.md, "For agents (M9a)": copied only when the API sends them, never added here.
const PASSED = ["Link", "Content-Usage", "Content-Signal", "tdm-reservation"];
const FORMATS: Record<string, string> = { json: "application/json", md: "text/markdown" };

function formatOf(request: Request, id: string): [bare: string, accept: string] | null {
  const ending = /\.(md|json)$/.exec(id)?.[1];
  if (ending) return [id.slice(0, -ending.length - 1), FORMATS[ending] ?? ""];
  return prefersMarkdown(request.headers.get("Accept")) ? [id, "text/markdown"] : null;
}

/** A .md or .json address, or an Accept that prefers Markdown, gets the API's own answer. */
function agentAnswer(request: Request, id: string): Promise<Response> | null {
  const format = formatOf(request, id);
  if (!format) return null;
  if (!isUuid(format[0])) return Promise.resolve(new Response(null, { status: 404 }));
  return apiForward(request, `/datasets/${format[0]}`, format[1]);
}

export const middleware: Route.MiddlewareFunction[] = [
  async ({ request, params }, next) => {
    const response = await (agentAnswer(request, params.id) ?? next());
    if (!/\baccept\b/i.test(response.headers.get("Vary") ?? "")) response.headers.append("Vary", "Accept");
    return response;
  },
];

function jsonldOf(request: Request, id: string) {
  return apiGet<Record<string, unknown>>(request, `/datasets/${id}/jsonld`).catch((error: unknown) => {
    console.error("GET jsonld failed", error); // the page still works without it
    return null;
  });
}

export async function loader({ request, params }: Route.LoaderArgs) {
  if (!isUuid(params.id)) return data(null, { status: 404 });
  const search = new URL(request.url).searchParams;
  const [read, jsonld] = await Promise.all([readRecord(request, `/datasets/${params.id}`), jsonldOf(request, params.id)]);
  if (!read) return data(null, { status: 404 });
  const { dataset, headers } = read;
  const extra = await forTab(request, dataset, search);
  const passed = new Headers(PASSED.flatMap((name) => (headers.has(name) ? [[name, headers.get(name) ?? ""]] : [])));
  return data({ dataset, jsonld, signs: signposts(headers.get("Link")), ...extra }, { headers: passed });
}

export function headers({ loaderHeaders }: Route.HeadersArgs) {
  return loaderHeaders;
}

export const meta: Route.MetaFunction = ({ loaderData }) => {
  if (!loaderData) return [{ title: "Dataset not found · ICRISAT Data Hub" }];
  const { dataset, jsonld, signs } = loaderData;
  return [
    { title: `${dataset.metadata.title ?? "Untitled dataset"} · ICRISAT Data Hub` },
    ...(dataset.metadata.description ? [{ name: "description", content: dataset.metadata.description.slice(0, 160) }] : []),
    // FAIR Signposting in the head too, exactly as the API sent it: one cite-as, none added.
    ...signs.map((sign) => ({ tagName: "link", ...sign })),
    ...(jsonld ? [{ "script:ld+json": jsonld }] : []),
  ] as Route.MetaDescriptors;
};

export async function clientAction({ request, params }: Route.ClientActionArgs) {
  return requestAccess(params.id, await request.formData());
}

function Page({ shown }: { shown: NonNullable<Route.ComponentProps["loaderData"]> }) {
  const signedIn = useSignedIn();
  const top = (
    <>
      <NextStep dataset={shown.dataset} signedIn={signedIn} />
      <OwnerTools dataset={shown.dataset} />
      <ReviewLink dataset={shown.dataset} />
    </>
  );
  return <Record shown={shown} top={top} />;
}

export default function DatasetPage({ loaderData }: Route.ComponentProps) {
  if (!loaderData) return <NotFoundHere what="Dataset" />;
  if (loaderData.dataset.status === "withdrawn") return <Withdrawn dataset={loaderData.dataset} />;
  return <Page shown={loaderData} />;
}
