# Portal (M8): brief for the frontend

Sima owns the portal: UI, UX and the frontend code. Henok owns the backend: database, API,
auth, security and the MCP server. The frontend decides nothing about access; it shows what the
API returns. If a screen needs something the API does not give, open an issue for Henok rather
than changing `backend/`.

## First pull request: the stack

Propose the stack in your first pull request, with a short reason. The two candidates:

| | Server-rendered (FastAPI + Jinja + htmx) | React app in `frontend/` |
|---|---|---|
| For | Pages work without JavaScript and stay light; one deployment; staff run Python | Rich interaction for review and admin screens; React Aria Components, TanStack Table and Query |
| Against | Accessible widgets (combobox, dialog) must be built or taken from a pattern library; the templates live inside `backend/` | A second build and deployment; public pages need server rendering to work without JavaScript (principle 2) |

Either way:

- Serve the portal from the same origin as the API. The session cookie is host-only and
  `SameSite=Lax`, and the API sends no CORS headers. In development, proxy `/api/v1` to the API.
- Keep the code in its own folder (`frontend/`, or `backend/src/hub/web/` for templates), so
  frontend and backend pull requests do not touch the same files.

## Principles

1. Finding data needs no account. Open datasets are readable and downloadable by anyone.
2. Search and dataset pages work without JavaScript and on a slow connection.
3. A new user can upload a file in under two minutes. The hub fills in what it can from the file.
4. Every dataset shows its access level and status with a badge and a plain word, never colour
   alone, never jargon.
5. A locked dataset always shows the next step: sign in, or request access.
6. Nothing looks published until a curator publishes it.
7. Licence and access never contradict each other on a page.
8. What is not there is hidden, not shown empty.
9. WCAG 2.2 AA throughout.

## The API

- Contract: OpenAPI at `/docs` and `/openapi.json` on a running API (`backend/README.md` says
  how to run it). All routes are under `/api/v1`.
- Sign-in: `POST /auth/login` sets the session cookie and returns a `csrf_token`. Send it as
  `X-CSRF-Token` on every POST, PUT, PATCH and DELETE. `GET /auth/me` returns it again after a
  page load. Sessions end after 12 hours idle or 7 days (provisional).
- Errors: `{"error": {"code": "...", "details": ...}}`. Map each `code` to a plain sentence.
  A hidden dataset is a 404, never a 403.
- `GET /datasets/{id}` returns `missing` (required fields still empty, a description under 50
  characters, and `files`), `status`,
  `released` versions, `citation`, `files`, `links`, and the embargo. Use them to decide what to
  show; do not recompute access in the browser.
- No account needed for search, dataset and version pages, file details, downloads, links,
  `GET /categories` and `GET /organisations` (names for filters). Without an account the API
  returns published, open data only; a stale session cookie reads as no account.
- Each dataset page embeds `GET /datasets/{id}/jsonld` in a `<script type="application/ld+json">`
  and links its Croissant file, `GET /datasets/{id}/croissant`. Serve dataset pages at
  `/datasets/{id}`: the citation, the JSON-LD and `GET /sitemap.xml` point there.
- After an upload, show `copies`: "This file, or a table in it, is already in: ..." for the
  datasets named, or "... is already in the hub" when only `elsewhere` is true. The same table
  saved in another format (CSV and Excel) counts. A 409 `duplicate_file`
  means the same file is already in the draft as `details.same_as`.
- A table may have at most 2,000 columns and a Word document at most 20 MB of text; past that
  the upload is refused with 422 `unreadable_file` (`details` says why). A CSV's table is named
  after the file. Wide tables are profiled on fewer rows: show `profiled_rows`.
- Dictionary edits: title, unit and standard name up to 300 characters, description up to
  10,000, no control characters; `rdfType` must be an `http(s)://` address. Send `null` to clear
  a field; anything else is 422.
- Uploads are scanned for malware. A 422 `malware_found` means the file was refused and not kept
  (`details.signature` names what was found); a 503 `scanner_unavailable` means the scanner is
  down: ask the uploader to try again later.
- Versions tab: `GET /datasets/{id}/diff?before=&after=` for the differences. When a curator
  publishes and gets 409 `looser_access`, show the access change from the diff and ask them to
  confirm; then publish again with `approve_looser_access: true`.
- Each table downloads as Parquet: `GET /datasets/{id}/files/{name}/tables/{index}/parquet`.
- Data tab preview: `GET /datasets/{id}/files/{name}/tables/{index}/preview` gives the first 20
  rows as `{columns, rows, truncated}`, for callers who may see the column profiles.
- The dataset record has `owner_name` (None when signed out), `created_at`, `updated_at`, and
  `status_at` with `status_reason`: when review last moved the version (submitted, returned,
  published, withdrawn) and the reviewer's reason. The review queue is ordered by `status_at`.
  Messages carry `author_name`.
- `GET /datasets/{id}`, `/versions/{n}` and search results say what the caller may do with the
  data: `can_download` (files, Parquet, link addresses) and `can_see_columns` (Data and
  Dictionary tabs, preview, quality report).
- Every file, preview, Parquet, Croissant, quality and link route takes `?version=1.0` for an
  earlier version the caller may see, so a cited version stays downloadable. Without it, the
  newest version. A withdrawn version's data is 403.
- `POST /auth/activate` returns `{id, email}`, so the sign-in page can show the new account.
- Pickers, signed in only: `GET /vocab/agrovoc?q=` (AGROVOC concepts from FAO's search, English;
  save `{uri, label}` in `subjects`, so pages show names without asking FAO) and `GET /vocab/terminag?q=` (standard name, unit, description, `obo`
  term). Both are 503 `vocabulary_unavailable` when FAO is down or this server has no terminag.
  A dictionary's `standard_name` must be a terminag variable (422 `unknown_standard_name`);
  title and description stay free text.
- Quality report, for the owner and the curator (review page):
  `GET /datasets/{id}/files/{name}/quality`. Per table: `rows`, `complete_rows`, and `findings`,
  each `{check, column, count, examples}`. Checks: `empty`, `not_type` ("3 of 4,210 values are
  not numbers"), `units_in_numbers`, `spelling_variants`, `out_of_range`, `blank_header`,
  `summary_rows`, `duplicate_rows`, `implausible_dates`, `impossible_coordinates`,
  `outside_coverage`, and the personal-data check: `personal_column`, `phone_numbers` and
  `email_addresses` (examples are masked, e.g. `+2519…78`), `precise_coordinates`, and
  `small_groups` ("N rows share their values on the columns in `examples` with fewer than 5
  rows"). None blocks submission; show them as things to check, personal data as "may contain
  personal data, please review".
  A 503 `busy` means the server is checking other data: try again in a moment. A 422 `too_big`
  (also from `GET /datasets/{id}/croissant`) means a table is too large to check here.
- Not there yet, coming from the backend: staff SSO.

## For agents (M9a): what the portal forwards and emits

The site has one domain. Besides `/api/...`, forward these to the backend unchanged (method,
`Accept`, `Authorization` and cookies included), and pass the backend's response headers through:

| Public address | Backend address | Why |
|---|---|---|
| `/.well-known/api-catalog` | `/api/v1/api-catalog` | RFC 9727 API catalogue (`application/linkset+json`) |
| `/llms.txt` | `/api/v1/llms.txt` | Markdown guide for language models |
| `/openapi.json`, `/docs` | `/openapi.json`, `/docs` | The API description the catalogue and llms.txt point to |
| `/mcp` | `/mcp` | The MCP server (every method; responses may stream) |
| `/sitemap.xml` | `/api/v1/sitemap.xml` | If the portal does not build its own |

Dataset pages (`/datasets/{id}`; version pages get signposts later):

- When the request's `Accept` weighs `text/markdown` above `text/html`, or the address ends in
  `.md`, answer with `GET /api/v1/datasets/{id}` sent with `Accept: text/markdown`, passing its
  body, `Content-Type` and headers through. A `.json` ending answers with the same route's JSON.
  Every dataset page response carries `Vary: Accept`.
- Copy the API response's `Link` header onto the HTML page response as it is (FAIR
  Signposting). Also write each entry as a `<link>` in the page head:
  `<https://…/versions/1.0>; rel="cite-as"` becomes
  `<link rel="cite-as" href="https://…/versions/1.0">`, with `type` and `profile` copied when
  present. There is exactly one `cite-as`; do not add another.
- Copy `Content-Usage`, `Content-Signal` and `tdm-reservation` from the API response onto the
  page when they are present. The API sends them only for data anyone may read; never add them
  yourself.

## Screens

| # | Screen | Who | Must have | API |
|---|---|---|---|---|
| 1 | Home and search | Everyone | Search box. Result card: title, organisation, updated date, summary, access and format badges, "found in N columns". Filters with counts; on a phone they sit in a tray with the result count visible. | `GET /search`, `/categories`, `/organisations` |
| 2 | Dataset page | Everyone | Title, access, status and version badges, citation, download or "request access". Tabs: Overview, Data (preview, column statistics), Dictionary, Files, Versions, Access and licence (terms, embargo date and reason, contact). | `GET /datasets/{id}`, `/files/{name}`, `/files/{name}/content`, `/versions/{n}`, `/links` |
| 3 | Sign-in and activation | Everyone | Plain error messages; no memory test. | `/auth/login`, `/auth/activate`, `/auth/logout` |
| 4 | Upload | Contributor | One flow, all steps visible: 1 files, 2 describe, 3 access and personal data, 4 check and submit. Drop zone with a visible "choose files" button. Per-file progress. Metadata pre-filled from the file. Save draft, preview and submit always in the same place. Errors at the top and beside each field. | `POST /datasets`, `PUT /draft`, `PUT /draft/files/{name}`, `PUT .../tables/{index}/schema`, `POST /status` |
| 5 | My datasets | Contributor | By status, what each waits for, the curator's reason and thread, edit, new version. | `GET /datasets`, `/messages`, `POST /versions` |
| 6 | Sharing | Owner | Access level and conditions, grants (person or domain, expiry), requests, embargo. Requests and person grants carry `user_name` and `user_email`; tell requesters the owner sees them. | `/grants`, `/access-requests`, `/embargo` |
| 7 | Review queue | Curator | Waiting datasets in my categories, oldest first; one page each with metadata, preview, dictionary, personal-data answer and thread. Publish, or return with a required reason. | `GET /review-queue`, `POST /status`, `/messages` |
| 8 | Admin | Admin | Users and roles, invitations, organisations, categories. | `/admin/...`, `/categories` |
| 9 | API tokens | Signed-in | Create (shown once), name, expiry, last used, revoke; a short curl and Python example. | `/auth/tokens` |
| 10 | External dataset | Contributor | The upload flow with a link in place of files; link status. | `PUT /draft/links/{name}` |
| 11 | For AI tools | Everyone | How to connect an MCP client, the tools, the limits, what is reachable. | `/mcp` |
| 12 | Withdrawn dataset | Everyone | A tombstone: title, citation, date and reason, no files. Signed out, only for datasets that were open and hold no personal data. | `GET /datasets/{id}` |

Every screen also needs these states:
- **Empty:** the one action to take.
- **Loading:** a skeleton.
- **Processing:** "profiling your file", announced to screen readers.
- **Error:** a plain sentence saying what to do.
- **No permission:** "sign in" or "request access", never a dead end.
- **Lost connection:** forms keep what was typed.

## Order

1. Wireframes for screens 1, 2, 4 and 7; try them with two or three staff.
2. Build 3, 4, 5 and 7 (contribute and review), then 1 and 2 (find and use), then the rest.
3. One screen per pull request.

## Checks for each pull request

- [ ] Works with keyboard only; focus is always visible.
- [ ] Works at 360 px wide; targets are at least 24 by 24 px.
- [ ] Anything done by dragging can also be done by clicking.
- [ ] Tables have headers and a caption.
- [ ] Every action a user can see is one the API allows.
- [ ] No preview or sample value is shown to a caller without file access.
- [ ] An end-to-end browser test covers the journey.

Done when people from three teams complete upload, review, search and download without help, on
a phone and a desktop, and the pages pass WCAG 2.2 AA checks.
