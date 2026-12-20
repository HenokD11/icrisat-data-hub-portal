import { PassThrough } from "node:stream";
import { createReadableStreamFromReadable } from "@react-router/node";
import { renderToPipeableStream } from "react-dom/server";
import { type EntryContext, type HandleDataRequestFunction, ServerRouter } from "react-router";
import { SESSION_COOKIE, STREAM_TIMEOUT_MS } from "./server/config.server";
import { contentSecurityPolicy, newNonce, securityHeaders } from "./server/security.server";

export const streamTimeout = STREAM_TIMEOUT_MS;

// With a session cookie the response can carry the user's data, so nothing may keep it.
function cacheControl(request: Request): string {
  const signedIn = request.headers.get("Cookie")?.includes(`${SESSION_COOKIE}=`);
  return signedIn ? "no-store" : "private, no-cache";
}

// Client navigations fetch loader data separately; it carries the same user data.
export const handleDataRequest: HandleDataRequestFunction = (response, { request }) => {
  response.headers.set("Cache-Control", cacheControl(request));
  securityHeaders(response.headers);
  return response;
};

export default function handleRequest(
  request: Request,
  status: number,
  headers: Headers,
  context: EntryContext,
) {
  const nonce = newNonce();
  if (process.env.NODE_ENV === "production") {
    headers.set("Content-Security-Policy", contentSecurityPolicy(nonce));
  }
  headers.set("Cache-Control", cacheControl(request));
  securityHeaders(headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Promise<Response>((resolve, reject) => {
    const app = <ServerRouter context={context} url={request.url} nonce={nonce} />;
    // Wait for everything: the page must work without JavaScript (docs/PORTAL.md principle 2).
    const { pipe, abort } = renderToPipeableStream(app, {
      nonce,
      onAllReady() {
        const body = new PassThrough();
        resolve(new Response(createReadableStreamFromReadable(body), { headers, status }));
        pipe(body);
      },
      onShellError: reject,
      onError(error) {
        status = 500;
        console.error(error);
      },
    });
    setTimeout(abort, streamTimeout + 1_000);
  });
}
