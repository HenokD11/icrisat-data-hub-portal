// The production routing (README.md, "Deploy") for end-to-end tests of the built portal:
// /api/, /mcp, /docs and /openapi.json go to the API, everything else to the portal. Not for production.
// shortcut: plain HTTP on localhost, no TLS or timeouts; use the real reverse proxy once ICRISAT picks one.
import http from "node:http";

const api = new URL(process.env.API_ORIGIN ?? "http://127.0.0.1:8000");
const portal = new URL(process.env.PORTAL_ORIGIN ?? "http://127.0.0.1:3000");
const toApi = /^\/(api\/|mcp|docs|openapi\.json)/;

http
  .createServer((request, response) => {
    const target = toApi.test(request.url ?? "") ? api : portal;
    const upstream = http.request(
      { host: target.hostname, port: target.port, path: request.url, method: request.method, headers: request.headers },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    upstream.on("error", () => response.writeHead(502).end());
    request.pipe(upstream);
  })
  .listen(Number(process.env.PORT ?? 5173));
