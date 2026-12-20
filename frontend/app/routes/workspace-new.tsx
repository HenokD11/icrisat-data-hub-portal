import { redirect } from "react-router";
import { BrowserForm, attempt, failed, text } from "../components/form";
import { RadioGroup } from "../components/fields";
import type { DatasetOut } from "../lib/api-types";
import { apiPost } from "../lib/browser-api";
import { signedIn } from "../server/api/workspace.server";
import type { Route } from "./+types/workspace-new";
import { useState } from "react";

export const meta: Route.MetaFunction = () => [{ title: "Start a dataset · ICRISAT Data Hub" }];

export async function loader({ request }: Route.LoaderArgs) {
  const me = await signedIn(request);
  return { organisations: me.organisations };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const organisation = text(await request.formData(), "organisation");
  const fields = failed([["organisation", "Choose the organisation this dataset belongs to.", !organisation]]);
  if (Object.keys(fields).length) return { fields };
  let id = "";
  const problem = await attempt(async () => {
    id = ((await apiPost("/datasets", { organisation_id: organisation })) as DatasetOut).id;
  });
  if (problem) return { fields, message: problem };
  return redirect(`/workspace/datasets/${id}/edit?step=1`);
}

export default function NewDataset({ loaderData, actionData }: Route.ComponentProps) {
  const { organisations } = loaderData;
  const only = organisations.length === 1 ? organisations[0] : undefined;
  const [chosen, setChosen] = useState(only?.id ?? null);
  if (!organisations.length) {
    return (
      <div className="narrow">
        <h1>Start a dataset</h1>
        <p>Your account isn't part of an organisation yet, so you can't start a dataset. Ask your hub administrator to add you to one.</p>
      </div>
    );
  }
  return (
    <div className="narrow">
      <h1>Start a dataset</h1>
      <p>You add files first; the hub reads them and fills in what it can. Nothing is published until a curator reviews it.</p>
      <BrowserForm result={actionData} legend="New dataset" submit={["Start", "Starting…"]} needs="Starting a dataset">
        {(fields) =>
          only ? (
            // One organisation: nothing to choose, so the page says where the dataset goes instead of asking.
            <p>
              <input type="hidden" name="organisation" value={only.id} />
              It will belong to <strong>{only.name}</strong>.
            </p>
          ) : (
          <RadioGroup
            name="organisation"
            label="Which organisation is this dataset from?"
            choices={organisations.map((o) => ({ value: o.id, label: o.name }))}
            value={chosen}
            onChange={setChosen}
            error={fields.organisation}
          />
          )
        }
      </BrowserForm>
    </div>
  );
}
