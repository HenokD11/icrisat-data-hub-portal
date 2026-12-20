import { apiForward } from "../server/api/client.server";
import type { Route } from "./+types/api-forward";

// Public address -> API path; both are served by the API on this same origin.
const TARGETS: Record<string, string> = {
  "/llms.txt": "/llms.txt",
  "/.well-known/api-catalog": "/api-catalog",
};

export function loader({ request }: Route.LoaderArgs) {
  const target = TARGETS[new URL(request.url).pathname];
  if (!target) return new Response(null, { status: 404 });
  return apiForward(request, target);
}
