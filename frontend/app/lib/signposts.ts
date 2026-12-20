/** FAIR Signposting and content negotiation for dataset pages (docs/PORTAL.md, "For agents (M9a)"). */

export type Signpost = { href: string; rel: string; type?: string; profile?: string };

/** The entries of a Link header, `<href>; rel="…"; type="…"`, with rel, type and profile kept. */
export function signposts(header: string | null): Signpost[] {
  return [...(header ?? "").matchAll(/<([^>]*)>([^<]*)/g)].flatMap(([, href = "", params = ""]) => {
    const found = Object.fromEntries([...params.matchAll(/(\w+)="([^"]*)"/g)].map(([, key = "", value = ""]) => [key, value]));
    const kept = Object.fromEntries(["type", "profile"].filter((key) => found[key]).map((key) => [key, found[key]]));
    return found.rel ? [{ href, rel: found.rel, ...kept }] : [];
  });
}

function weight(accept: string, kind: string): number {
  const part = accept.split(",").find((p) => p.split(";")[0]?.trim().toLowerCase() === kind);
  if (part === undefined) return 0;
  const q = /;\s*q=([\d.]+)/.exec(part)?.[1];
  return q === undefined ? 1 : Number(q);
}

/** True when the request weighs text/markdown above text/html, as agents that want Markdown do. */
export function prefersMarkdown(accept: string | null): boolean {
  return weight(accept ?? "", "text/markdown") > weight(accept ?? "", "text/html");
}
