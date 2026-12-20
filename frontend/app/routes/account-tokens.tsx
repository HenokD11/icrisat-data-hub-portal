import { Examples, NewToken, TokenList, tokenAction } from "../account/tokens";
import { FormAlert } from "../components/form";
import { requestOrigin, shownOrigin } from "../lib/address";
import type { TokenOut } from "../lib/api-types";
import { apiGet } from "../server/api/client.server";
import { signedIn } from "../server/api/workspace.server";
import type { Route } from "./+types/account-tokens";

export const meta: Route.MetaFunction = () => [{ title: "API tokens · ICRISAT Data Hub" }];

export async function loader({ request }: Route.LoaderArgs) {
  await signedIn(request);
  const tokens = await apiGet<TokenOut[]>(request, "/auth/tokens");
  // shortcut: the address this page was asked for; behind a TLS proxy set its Host and X-Forwarded-Proto, or add a PUBLIC_URL setting
  return { tokens, origin: shownOrigin(requestOrigin(request)), now: Date.now() };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return tokenAction(await request.formData());
}

export default function AccountTokens({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div className="tokens">
      <h1>API tokens</h1>
      <p>A token lets a script or agent use the hub as you. Keep it secret, like a password.</p>
      <NewToken result={actionData} first={!loaderData.tokens.length} />
      <section aria-labelledby="list-h">
        <h2 id="list-h">Your tokens</h2>
        {actionData?.intent === "revoke" && actionData.message ? <FormAlert>{actionData.message}</FormAlert> : null}
        <TokenList tokens={loaderData.tokens} now={loaderData.now} />
      </section>
      <Examples origin={loaderData.origin} />
    </div>
  );
}
