# ICRISAT Data Hub backend

FastAPI + PostgreSQL 18 (synchronous SQLAlchemy 2, Alembic, Argon2id). Built so the whole
backend reads in one sitting: one file per feature, tables hold current state, and the
append-only `audit_events` table is the history of every change.

| File | What it holds |
|---|---|
| `app.py` | Routers, `verb_noun` operation ids, the error envelope `{"error": {"code", "details"}}` (`Retry-After` on 429), body limits, protective headers, `/health` and `/ready` (database, file store, clamd) |
| `sweep.py` | Nightly clean-up: stored bytes nothing points at, temporary files, expired sessions |
| `security.py` | Session (cookie + CSRF) or bearer-token caller, password hashing, the admin gate |
| `auth.py` | Sign-in, sign-out, invitation activation, `GET /auth/me`, personal API tokens |
| `admin.py` | Users (access + affiliations in one `PATCH`), invitations |
| `access.py` | Access as a tagged union: `disabled`, `contributor`, `curator` (+ categories), `admin` |
| `authz.py` | Who may see a record or read data: each rule written once, as SQL |
| `grants.py` | Grants, access requests with a data use agreement, embargo |
| `links.py` | External pointers (API, remote file, database, STAC, COG, Zarr) and the daily link check |
| `search.py` | Full-text search with filters, counts and "did you mean", behind the access rules |
| `mcp_server.py` | The AI interface: an MCP server at `/mcp` with four read-only tools, each described with its limits for a model |
| `mcp_calls.py` | Who calls MCP (token or anonymous address, client name), their rate limit and audit line, what they may read, and the `source` to cite with each preview or query |
| `query.py` | Bounded query: one SELECT in a locked-down, in-memory DuckDB over views of the Parquet copies, in a child process; errors cut short, paths left out |
| `dcat.py` | DCAT 3 catalogue of the datasets anyone may read, checked against DCAT-AP 3 in CI |
| `duplicates.py` | Duplicate files by SHA-256, refused twice in a draft; the same bytes or the same table reported across datasets |
| `quality.py` | The quality report per table: profile counts plus DuckDB checks over the Parquet copy, in a query slot (503 `busy`, 422 `too_big`) |
| `privacy.py` | The personal-data check in the quality report: column names, phone and email values (masked), precise coordinates, k-anonymity |
| `agents.py` | The dataset record as Markdown (`Accept: text/markdown`), FAIR Signposting `Link` headers, AI-use signals on open data |
| `discovery.py` | RFC 9727 API catalogue and llms.txt, served by the portal at the site root |
| `export.py` | schema.org JSON-LD for each dataset, and the sitemap |
| `croissant.py` | Croissant 1.1 with responsible-AI fields; Excel and Word tables via their Parquet copies |
| `parquet.py` | A typed Parquet copy of every table, next to the original (query, preview and table downloads read it), and each table's fingerprint |
| `oai.py` | OAI-PMH 2.0 for repositories such as CGSpace: verbs, arguments, errors, paging |
| `oai_records.py` | Which datasets are harvested, and their records as `oai_dc` or CG Core in DSpace `dim` |
| `organisations.py` | Organisations, ROR id check, email domains (a registry only) |
| `catalogue.py` | Categories |
| `metadata.py` | The dataset metadata profile: required fields, controlled lists as types |
| `datasets.py` | Dataset registration and drafts |
| `files.py` | File uploads to a draft, stored once by SHA-256 |
| `scan.py` | Malware scan of every upload by clamd before it is read; fails closed |
| `reviews.py` | Review workflow: submit, return, publish, withdraw; review thread; review queue |
| `tables.py` | Readers: CSV, every Excel sheet (python-calamine), Word tables; refuses unreadable files and tables over 2,000 columns with a reason; which text fits each column type |
| `describe.py` | Column profiles and the draft data dictionary (Frictionless Table Schema v2) |
| `terminag.py` | Carob's terminag vocabulary, for column name, unit and range suggestions |
| `versions.py` | New versions of a published dataset; earlier versions stay readable |
| `audit.py` | Typed audit events and the failure counts behind every rate limit |
| `dataset_events.py` | Audit events about datasets |
| `models.py` | All tables |
| `cli.py` | `python -m hub.cli bootstrap-admin EMAIL NAME` (first Admin only) |

## Run locally

Put these in `backend/.env` (`backend/.env.test` for the test database, whose name must end in
`_test`). The app does not start without them:

| Variable | What |
|---|---|
| `DATABASE_URL` | `postgresql+psycopg://...`. A database beyond this machine needs `?sslmode=verify-full`, or the app refuses to start. |
| `HUB_AUTH_SECRET` | 32+ random characters; changing it signs everyone out and voids tokens and invitations |
| `PUBLIC_URL` | The hub's address, `https://...` (`http://` only for localhost). It goes into citations and harvested OAI identifiers, so set it once. |
| `ADMIN_EMAIL` | Given to harvesters by OAI-PMH |
| `FILES_DIR` | Absolute path for uploaded files, on storage that outlives the app (a volume, backed up) |
| `CLAMD_ADDRESS` | Required. `host:port` of clamd (ClamAV, `StreamMaxLength` ≥ 200M); every upload is scanned and refused while it does not answer. `off` turns scanning off, for development and tests only (a warning at startup). |

```bash
uv sync
uv run alembic upgrade head
uv run uvicorn hub.app:app --reload        # behind a proxy add --forwarded-allow-ips
uv run python -m hub.cli bootstrap-admin you@icrisat.org "Your Name"
```

In production, run migrations as a release step, then
`uvicorn hub.app:app --workers 4 --proxy-headers --forwarded-allow-ips=<the proxy's address>`
(never `*` on a directly exposed host: sign-in and anonymous MCP limits count by client address).
The load balancer asks `GET /api/v1/ready`. Schedule daily: `python -m hub.links` (link check)
and `python -m hub.sweep` (clean-up).

Limits: each user but an admin may start 50 datasets and upload 10 GiB a day (429 `too_many_datasets`,
`upload_quota`). Limit requests per visitor address at the reverse proxy, the only part that
sees it: the portal reads the API itself, so the API sees the portal's address. Start with
about 60 requests a minute per address for `/` and `/api/v1/search`.

Database roles: the app must not own the schema, or it could drop the trigger that keeps
`audit_events` append-only. Migrations run as an owner role; the app connects as a role that
owns nothing:

```sql
CREATE ROLE hub_owner LOGIN PASSWORD '...';  -- runs migrations, owns every table
CREATE ROLE hub_app LOGIN PASSWORD '...';    -- the app
CREATE DATABASE hub OWNER hub_owner;
\c hub
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO hub_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hub_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hub_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hub_owner IN SCHEMA public GRANT USAGE ON SEQUENCES TO hub_app;
```

Run `alembic upgrade head` with `DATABASE_URL` naming `hub_owner`, and the app with `hub_app`.
After each migration, as `hub_owner`: `REVOKE UPDATE, DELETE ON audit_events FROM hub_app;`

Tests are end-to-end journeys through HTTP against a real database:

```bash
set -a; . ./.env.test; set +a
uv run alembic upgrade head && uv run pytest -q
```

## Simplicity gates (CI fails on any of them)

Pyright strict; Ruff with complexity ≤ 5, ≤ 4 arguments, ≤ 5 branches, ≤ 25 statements per
function; complexipy cognitive complexity ≤ 8; vulture for dead code; no file over 250 lines.
If a change does not fit, simplify the change rather than the gate.

## Policy in code

Sessions: 12 h idle, 7 days absolute. Tokens: `hub_pat_…`, 30 days by default, 90 max, 20 per
user, session-only to manage. Invitations: `hub_inv_…`, 7 days, grant Contributor. Limits per
IP per 15 minutes: 20 failed sign-ins (5 per email), 10 failed activations, 30 rejected tokens
(a valid token still gets in). A disabled account is refused even with a session or token.
Admin routes need a browser session; every admin change takes one database lock and re-checks
the actor; the last Admin cannot be removed.
Decisions and their status: [`docs/DECISIONS.md`](../docs/DECISIONS.md).
