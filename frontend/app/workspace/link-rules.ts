/** The API's rules for a link to data held elsewhere, checked here first so each field gets its own sentence. */

export const KINDS = [
  { value: "api", label: "Web API" },
  { value: "file", label: "File on another site" },
  { value: "database", label: "Database" },
  { value: "stac", label: "STAC catalogue" },
  { value: "cog", label: "Cloud-optimised GeoTIFF" },
  { value: "zarr", label: "Zarr store" },
];

export type LinkForm = { name: string; kind: string; url: string; secret_env: string };

// The same patterns as the API's LinkName and EnvName (backend/src/hub/links.py).
const NAME = /^[\p{L}\p{N}_\- .()]{1,100}$/u;
const ENV = /^[A-Z][A-Z0-9_]{0,63}$/;

function urlProblem(url: string): string | undefined {
  if (!URL.canParse(url) || !url.includes("://")) return "Enter the full address, starting with https:// or another scheme such as s3://.";
  const parsed = new URL(url);
  if (parsed.username || parsed.password) return "Take the user name and password out of the address. Name the credential below instead.";
  return undefined;
}

/** Field errors by input name; empty when the link can be sent. */
export function linkProblems(link: LinkForm): Record<string, string> {
  const problems: [string, string | undefined][] = [
    ["link-name", NAME.test(link.name) ? undefined : "Give the link a name of up to 100 letters, digits, spaces, dots, dashes, underscores or brackets."],
    ["link-kind", KINDS.some((k) => k.value === link.kind) ? undefined : "Choose what kind of data it is."],
    ["link-url", urlProblem(link.url)],
    ["link-secret", !link.secret_env || ENV.test(link.secret_env) ? undefined : "Use capital letters, digits and underscores, starting with a letter, like SOIL_API_KEY."],
  ];
  return Object.fromEntries(problems.filter((p): p is [string, string] => !!p[1]));
}

// The check's own words the owner can act on (backend/src/hub/links.py); anything else is a raw error.
const PLAIN = /^(?:HTTP \d{3}|too many redirects|not a public address)$/;

/** Why a link is not working, from its full status on GET /datasets/{id}/links; undefined when the status word says enough. */
export function reasonOf(status: string): string | undefined {
  const reason = /^(?:broken|refused): (.*)$/s.exec(status)?.[1];
  if (reason === undefined) return undefined;
  return PLAIN.test(reason) ? reason : "the hub couldn't connect";
}
