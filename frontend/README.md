# ICRISAT Data Hub portal

The web portal for the hub (`docs/PORTAL.md`): React Router 8 in framework mode, server-rendered, with
TypeScript. It reads the API in `backend/` and never changes it.

**The one rule:** the Node server only *reads* (loaders send GET requests to the API, passing on the
`__Host-hub_session` cookie and nothing else). Every *write* goes from the browser straight to `/api/v1` with the
`X-CSRF-Token` header. Pages are rendered completely on the server, so public pages work without JavaScript.

## Run locally

You need Node 24 (`.nvmrc`) and the API running on `http://localhost:8000` (`backend/README.md`).

```bash
npm ci
npm run dev            # http://localhost:5173, proxies /api/v1 and /mcp to the API
```

Open the portal at `http://localhost:5173`, not `127.0.0.1`. The session cookie is `Secure`, and browsers accept it over plain
HTTP only on `localhost`.

## Checks

| Command | What |
|---|---|
| `npm run typecheck` | Route types, then `tsc` (strict) |
| `npm run lint` | ESLint: complexity ≤ 5, ≤ 4 parameters, depth ≤ 2, files ≤ 250 lines, jsx-a11y strict |
| `npm run knip` | Unused files, exports and dependencies |
| `npm test` | Unit tests with Node's built-in runner (`app/**/*.test.ts`) |
| `npm run api-types` | Regenerates `app/lib/api-types.d.ts` from the running API's `/openapi.json`; never edit it by hand |
| `npm run build` | Production build |
| `npm run test:e2e` | Playwright journeys against the real API, in desktop, 360 px and no-JavaScript projects, with axe |

### End-to-end tests

The journeys use a real API on a throwaway PostgreSQL 18 database. Nothing is mocked, and no production data is used.
The API's own CLI creates the first account:

```bash
# in backend/, with DATABASE_URL and HUB_AUTH_SECRET pointing at a disposable database,
# PUBLIC_URL, ADMIN_EMAIL and an absolute FILES_DIR set (the API will not start without them)
uv run alembic upgrade head
echo "$E2E_PASSWORD" | uv run python -m hub.cli bootstrap-admin "$E2E_EMAIL" "$E2E_NAME"
uv run uvicorn hub.app:app --port 8000
```

```bash
# in frontend/
E2E_EMAIL=… E2E_PASSWORD=… E2E_NAME=… npm run test:e2e
```

Playwright starts the development server itself unless `PORTAL_URL` points at a running portal.
`.github/workflows/frontend-ci.yml` does all of this on every frontend pull request, against the production build,
so the Content-Security-Policy is tested too. The built portal runs on port 3000 behind `scripts/e2e-proxy.ts`,
which routes like the production proxy (the browser posts to `/api/v1` on the portal's origin):

```bash
npm run build && PORT=3000 npm start &
node scripts/e2e-proxy.ts &   # :5173 → /api/ to :8000, the rest to :3000
PORTAL_URL=http://localhost:5173 E2E_EMAIL=… E2E_PASSWORD=… E2E_NAME=… npm run test:e2e
```

## Deploy (draft runbook)

One origin, two processes, behind one reverse proxy:

| Path | Goes to |
|---|---|
| `/api/`, `/mcp`, `/docs`, `/openapi.json` | the API (uvicorn) |
| everything else | the portal (`npm start`, port 3000 by default) |

The portal itself forwards `/llms.txt` and `/.well-known/api-catalog` to the API (`app/routes/api-forward.ts`),
so they work the same in development, CI and production.

```bash
npm ci && npm run build      # on the build machine
npm ci --omit=dev            # on the server, next to build/
API_ORIGIN=http://127.0.0.1:8000 PORT=3000 NODE_ENV=production npm start
```

- Run it as one service (systemd unit or container). To roll back, keep the previous `build/` directory and restart.
- Health checks: `/` returns 200, and `/api/v1/health` returns `{"status":"ok"}`.
- The portal sends a nonce Content-Security-Policy on pages, and `Cache-Control: no-store` when a session
  cookie is sent (`private, no-cache` otherwise). Built files under
  `/assets/` have hashed names and can be cached for a long time.
- The proxy sets HSTS, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
  It allows request bodies above 200 MB with buffering off for uploads, and a read timeout long enough for file profiling.
- The API needs `PUBLIC_URL` set to the portal's address, and uvicorn's `--forwarded-allow-ips` set to the proxy only.

Which proxy ICRISAT uses, and who configures it, is still to be decided with Henok.
