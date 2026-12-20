/** Admin pages: signed-in admins only; anyone else gets a 404, never a 403 (docs/PORTAL.md). */
import type { Me } from "../../lib/api-types";
import { signedIn } from "./workspace.server";

export async function adminOnly(request: Request): Promise<Me> {
  const me = await signedIn(request);
  if (me.access.role !== "admin") throw new Response(null, { status: 404 });
  return me;
}
