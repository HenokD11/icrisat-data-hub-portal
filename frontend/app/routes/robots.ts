import { requestOrigin } from "../lib/address";
import type { Route } from "./+types/robots";

// The sitemap address must be absolute; the API serves it on this same origin.
export function loader({ request }: Route.LoaderArgs) {
  const origin = requestOrigin(request);
  const body = `User-agent: *\nAllow: /\nSitemap: ${origin}/api/v1/sitemap.xml\n`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
