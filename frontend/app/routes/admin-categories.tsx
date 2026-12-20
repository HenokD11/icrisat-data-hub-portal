import { adminAction } from "../admin/actions";
import { Categories } from "../admin/catalogue";
import { AdminNav } from "../admin/nav";
import type { CategoryOut } from "../lib/api-types";
import { adminOnly } from "../server/api/admin.server";
import { apiGet } from "../server/api/client.server";
import type { Route } from "./+types/admin-categories";

export const meta: Route.MetaFunction = () => [{ title: "Admin: categories · ICRISAT Data Hub" }];

export async function loader({ request }: Route.LoaderArgs) {
  await adminOnly(request);
  return { categories: await apiGet<CategoryOut[]>(request, "/categories") }; // admins also get inactive ones
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return adminAction(await request.formData());
}

export default function AdminCategories({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div className="admin">
      <h1>Admin</h1>
      <AdminNav />
      <Categories categories={loaderData.categories} result={actionData} />
    </div>
  );
}
