import { useEffect } from "react";
import { Link, type ShouldRevalidateFunctionArgs, useSearchParams } from "react-router";
import type { DatasetOut } from "../lib/api-types";
import { activeCategories, fileTables, signedIn, visibleDataset } from "../server/api/workspace.server";
import { ActionBar } from "../workspace/action-bar";
import { useDraft } from "../workspace/draft";
import { StepAccess } from "../workspace/step-access";
import { StepCheck } from "../workspace/step-check";
import { StepDescribe } from "../workspace/step-describe";
import { StepFiles } from "../workspace/step-files";
import { CuratorNote, StepBar, StepNav } from "../workspace/step-nav";
import type { Route } from "./+types/workspace-edit";

const EDITABLE = ["draft", "returned"];

export const meta: Route.MetaFunction = () => [{ title: "Edit dataset · ICRISAT Data Hub" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const me = await signedIn(request);
  const [dataset, categories] = await Promise.all([visibleDataset(request, params.id), activeCategories(request)]);
  const editable = dataset.owner_id === me.id && EDITABLE.includes(dataset.status);
  const tables = editable ? await fileTables(request, dataset) : {};
  return { dataset, categories, tables, me: { id: me.id, name: me.name, email: me.email } };
}

// Changing step only changes ?step=; the draft lives in memory, so nothing needs reloading.
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return currentUrl.pathname !== nextUrl.pathname && defaultShouldRevalidate;
}

function Editor({ dataset, categories, me, tables }: Route.ComponentProps["loaderData"]) {
  const draft = useDraft(dataset, me, tables);
  const [params] = useSearchParams();
  const step = Math.min(Math.max(Number(params.get("step")) || 1, 1), 4);
  const { dirty, saving, save } = draft;
  useEffect(() => {
    if (step === 4 && dirty && !saving) void save(); // step 4 checks the saved document
  }, [step, dirty, saving, save]);
  return (
    <>
      <nav aria-label="Breadcrumb" className="breadcrumbs">
        <ol>
          <li><Link to="/workspace">My datasets</Link></li>
          <li aria-current="page">{draft.metadata.title ?? "Untitled dataset"}</li>
        </ol>
      </nav>
      <h1>{draft.metadata.title ?? "New dataset"}</h1>
      <StepBar step={step} missing={draft.dataset.missing} />
      <CuratorNote dataset={dataset} />
      {/* Every step stays mounted, so an upload keeps going while you fill in another step. */}
      <div hidden={step !== 1}><StepFiles draft={draft} /></div>
      <div hidden={step !== 2}><StepDescribe draft={draft} categories={categories} /></div>
      <div hidden={step !== 3}><StepAccess draft={draft} /></div>
      <div hidden={step !== 4}><StepCheck draft={draft} categories={categories} /></div>
      <StepNav step={step} />
      <ActionBar draft={draft} step={step} />
    </>
  );
}

function Blocked({ dataset, title }: { dataset: DatasetOut; title: string }) {
  return (
    <div className="narrow">
      <h1>{title}</h1>
      <p>{dataset.metadata.title ?? "This dataset"} is {dataset.status === "submitted" ? "with a curator for review" : `marked ${dataset.status}`}.</p>
      <p><Link to="/">Go to the home page</Link></p>
    </div>
  );
}

export default function EditDataset({ loaderData }: Route.ComponentProps) {
  const { dataset, me } = loaderData;
  if (dataset.owner_id !== me.id) return <Blocked dataset={dataset} title="Only the owner can edit this dataset" />;
  if (!EDITABLE.includes(dataset.status)) return <Blocked dataset={dataset} title="This version can't be changed now" />;
  return <Editor {...loaderData} />;
}
