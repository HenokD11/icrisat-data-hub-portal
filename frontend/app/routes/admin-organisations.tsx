import { adminAction } from "../admin/actions";
import { Organisations } from "../admin/catalogue";
import { AdminNav } from "../admin/nav";
import type { OrganisationOut } from "../lib/api-types";
import { adminOnly } from "../server/api/admin.server";
import { apiGet } from "../server/api/client.server";
import type { Route } from "./+types/admin-organisations";

export const meta: Route.MetaFunction = () => [{ title: "Admin: organisations · ICRISAT Data Hub" }];

export async function loader({ request }: Route.LoaderArgs) {
  await adminOnly(request);
  return { organisations: await apiGet<OrganisationOut[]>(request, "/admin/organisations") };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return adminAction(await request.formData());
}

export default function AdminOrganisations({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div className="admin">
      <h1>Admin</h1>
      <AdminNav />
      <Organisations organisations={loaderData.organisations} result={actionData} />
    </div>
  );
}
