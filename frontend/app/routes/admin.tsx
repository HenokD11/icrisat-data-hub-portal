import { requestOrigin } from "../lib/address";
import { adminAction } from "../admin/actions";
import { AdminNav } from "../admin/nav";
import { Invite, Waiting } from "../admin/invite";
import { Users } from "../admin/users";
import type { CategoryOut, OrganisationOut, Pending, UserOut } from "../lib/api-types";
import { adminOnly } from "../server/api/admin.server";
import { apiGet } from "../server/api/client.server";
import type { Route } from "./+types/admin";

export const meta: Route.MetaFunction = () => [{ title: "Admin: people · ICRISAT Data Hub" }];

export async function loader({ request }: Route.LoaderArgs) {
  const me = await adminOnly(request);
  const [users, invitations, organisations, categories] = await Promise.all([
    apiGet<UserOut[]>(request, "/admin/users"),
    apiGet<Pending[]>(request, "/admin/invitations"),
    apiGet<OrganisationOut[]>(request, "/admin/organisations"),
    apiGet<CategoryOut[]>(request, "/categories"),
  ]);
  // shortcut: the address this page was asked for, as API tokens do; behind a TLS proxy set Host and X-Forwarded-Proto
  return { users, invitations, organisations, categories, meId: me.id, origin: requestOrigin(request) };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return adminAction(await request.formData());
}

export default function AdminPeople({ loaderData, actionData }: Route.ComponentProps) {
  const { users, invitations, organisations, categories, meId, origin } = loaderData;
  return (
    <div className="admin">
      <h1>Admin</h1>
      <AdminNav />
      <Invite result={actionData} origin={origin} />
      <Waiting invitations={invitations} />
      <Users users={users} meId={meId} result={actionData} lists={{ organisations, categories }} />
    </div>
  );
}
