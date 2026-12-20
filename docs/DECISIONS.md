# Decision register

Status: **Approved (Henok)** with where it was decided, **Provisional** (engineering default,
open to change), **Open** (needs a decision), **Deferred** (later milestone).

## Simplicity (Henok, 2026-12-12)

| Decision | Status | Notes |
|---|---|---|
| Simplicity first: minimum code, strict types, tagged unions; overengineering must fail CI | Approved (Henok) | Gates in `backend/pyproject.toml` and CI: Pyright strict, Ruff complexity ≤ 5 and argument/branch/statement limits, complexipy ≤ 8, vulture, 250-line files. |
| Synchronous SQLAlchemy | Approved (Henok) | No async database code. |
| One database user until go-live | Approved (Henok) | A restricted runtime user (no DELETE on `audit_events`, no DDL) is an M12 go-live item. |
| Tables hold current state; `audit_events` is the history | Approved (Henok) | No `revoked_at`/`ended_at` columns. Removing a role, membership, curator category, token or invitation deletes the row and writes a typed audit event. |
| One baseline migration; end-to-end journey tests | Approved (Henok) | Replaces migrations 0001–0009 (nothing was deployed). |

## Accounts and sign-in

| Decision | Status | Notes |
|---|---|---|
| Accounts come only from Admin invitations; no public registration | Approved (Henok, PR #11) | Activation grants Contributor. Activation is not email verification. |
| Invitation lifetime 7 days; survives a change to the issuing Admin | Approved (Henok, PR #11) | `hub_inv_…`, stored as an HMAC, single use. |
| At most 10 failed activations per IP per 15 minutes | Approved (Henok, PR #11) | |
| Local email + password now; institutional SSO later | Provisional | SSO waits for the identity provider choice. |
| Passwords: 15–256 characters, Argon2id library defaults, re-hashed when parameters change | Provisional | D-01. |
| D-02 sessions: 12 h idle, 7 days absolute, `SameSite=Lax`, `__Host-` cookie | Open | Pending Henok. Constants in `security.py`. |
| Sign-in limits: 20 failures per IP, 5 per email and IP, per 15 minutes | Provisional | D-16. Counted from audit events; no separate table. |
| Duplicate email returns `409` | Provisional | D-18. |
| Email delivery, email verification, password change | Deferred | |

## Personal API tokens

| Decision | Status | Notes |
|---|---|---|
| 30 days by default, 90 at most, 20 per user | Approved (Henok, PR #9) | Constants in `auth.py`. |
| 30 rejected bearer attempts per IP per 15 minutes; a blocked IP is refused even with a valid token | Approved (Henok, PR #9) | Changed by the audit fixes below: a valid token now gets in. |
| Shown once; stored as an HMAC keyed with `HUB_AUTH_SECRET` | Approved (Henok, PR #9) | Rotating the secret invalidates every session and token (emergency switch). |
| Tokens are managed from a browser session only | Provisional | A token cannot create or list tokens. |
| Admin revocation of one user's token | Open | Disabling the account removes all of its tokens. |

## Roles and governance

| Decision | Status | Notes |
|---|---|---|
| Exactly three roles: Contributor, Curator, Admin | Approved (Henok, PR #11) | Stored as one `users.role` value, plus `disabled`. |
| Curator is per category; the role alone grants nothing | Approved (Henok, PR #11, #15) | |
| Deactivating a category removes its curators; reactivating restores none | Approved (Henok, PR #15) | |
| First Admin through the CLI only; the last Admin cannot be removed | Approved (Henok) | Every admin change takes one advisory lock and re-checks the actor. |
| Disabling removes sessions and tokens; re-enabling needs an explicit role | Provisional | Earlier Admin or Curator access is never restored silently. |
| Admin routes need a browser session (no bearer tokens) | Provisional | |

## Organisations

| Decision | Status | Notes |
|---|---|---|
| Membership is affiliation only; several per user; no self-service | Approved (Henok, PR #11) | |
| A dataset picks one owning organisation at creation | Approved (Henok, PR #11) | With dataset registration. |
| ROR id (optional, unique, offline checksum) and a CGIAR flag | Approved (Henok, M2) | `is_cgiar` defaults to false. |
| Email domains are a registry only; the same domain may belong to several organisations | Approved (Henok, M2) | Nothing derives membership from a domain until email verification exists. |
| Deactivating an organisation ends its memberships; reactivating restores none | Provisional | Mirrors the category rule; was Open. |
| Dataset access levels and grants | Provisional | Henok deferred them until after the catalogue; now built, see Access control. |

## Datasets and metadata

| Decision | Status | Notes |
|---|---|---|
| Registering needs membership of the owning organisation; it creates draft 1.0 | Provisional | `409 not_a_member` otherwise. |
| A draft is its owner's alone (not even Admins see it); reviewers see it from submission; everyone signed in once published or withdrawn | Provisional | Anyone who may not see a dataset gets `404`. Public (signed-out) access comes with access levels. |
| A draft may be incomplete; `missing` lists the required fields still empty, plus `files` until one is attached | Provisional | Required: CGSpace's seven (title, authors, issue date, type, licence, access, citation) plus category, description, contact and the personal-data answer. The citation is generated, never typed. |
| Saving a draft replaces its whole metadata document | Provisional | No field-by-field patch; the form always sends the full draft. |
| Controlled lists are types: ISO 3166-1 alpha-2 countries, ISO 639-3 languages, AGROVOC concept URIs, ORCID with its check digit | Provisional | Free text is refused with `422`. Country and language codes come from `pycountry`. |
| Licences: CC-BY-4.0, CC-BY-SA-4.0, CC-BY-NC-4.0, CC-BY-NC-SA-4.0, CC0-1.0, ODbL-1.0 (SPDX ids) | Provisional | A placeholder list; revisit with the access levels. |
| Dataset types: Dataset, Database, Map, Image, Software | Open | Confirm against the CGSpace type list. |
| Coverage is either a bounding box or a named area, plus optional start and end dates | Provisional | Named areas become a gazetteer lookup later. |
| UN M.49 regions, ROR-linked authors, editable vocabularies | Deferred | M5. |

## Files

| Decision | Status | Notes |
|---|---|---|
| Upload through the API, one request per file (`PUT …/draft/files/{name}`), to a local folder | Provisional | Browser-to-S3 resumable uploads (plan M4) replace this once the storage service is chosen (M12). |
| Bytes stored once under their SHA-256, computed by the server | Provisional | Storage names never come from the user; identical files share one copy. |
| 200 MB per file, 50 files per version | Provisional | `413 file_too_large`, `409 too_many_files`. Constants in `files.py`. |
| Types: CSV, XLSX, XLS, DOCX; the content must match the extension | Provisional | `415 file_type_mismatch`. Malware scan, macro check and parsing come with ingest. |
| Uploading the same name replaces the file; removing a file leaves its bytes until a sweep exists | Provisional | |

## Review workflow (M3)

| Decision | Status | Notes |
|---|---|---|
| Statuses draft, submitted, returned, published, withdrawn; the allowed moves live in `reviews.MOVES` | Provisional | One route, `POST /datasets/{id}/status`, with a tagged `action`: submit, return, publish, withdraw. |
| The owner submits a complete dataset; a reviewer (Admin, or a Curator of its category) returns, publishes or withdraws | Approved (Henok, 2026-12-16, after the security review) | A curator may publish their own dataset; the audit event is its review record. A small team; a second reviewer would leave datasets waiting. |
| Returning and withdrawing need a reason, posted to the dataset's thread | Provisional | |
| One thread per dataset between its owner and its reviewers; readers of a published dataset are not in it | Provisional | |
| Only draft and returned versions are edited; submitted and published ones are frozen | Provisional | Editing a published dataset (a new version) comes with M5. |
| A withdrawn dataset keeps its address and shows status `withdrawn` | Provisional | The public tombstone page comes with the portal. |
| Emails for submit (to the category's curators), return, publish and withdraw (to the owner) | Provisional | Logged on `hub.mail` until an email service is chosen. No curator for the category means nobody is told yet. |

## Reading files and the data dictionary (M4)

| Decision | Status | Notes |
|---|---|---|
| Files are read during the upload request; one that cannot be read is refused with a reason (`422 unreadable_file`) and not stored | Provisional | A 16 MB, 300,000-row CSV takes about 2 s. Background jobs come when an ingest step is slow. |
| Readers: CSV (UTF-8 or Windows-1252, delimiter detected), every Excel sheet, Word tables | Provisional | A Word file without tables is accepted with none. Legacy `.xls` is stored but not read. |
| Macros and archives that unpack past 2 GB are refused | Provisional | Malware scanning: see Upload safety (M4). |
| A column takes the most specific type (integer, number, ISO date, string) that 95% of its values fit; the rest are counted as `not_type` | Provisional | Non-ISO dates stay text, following Carob's standard. |
| Profiles cover the first 100,000 rows; the row count covers all | Provisional | Moves to DuckDB with the Parquet copy. |
| The data dictionary is a Table Schema per table; the owner edits titles, descriptions, units, standard names and ontology terms, never names or types | Provisional | |
| Column names that match a Carob terminag variable (units in brackets ignored) get its unit, ontology term and a range check | Provisional | terminag is read from `TERMINAG_DIR`, not bundled, until its GPL-3.0 licence question is answered. |
| Column profiles are shown to the owner and reviewers only | Provisional | Top values can hold personal data; access levels will decide who else reads them. |

## Versions (M5)

| Decision | Status | Notes |
|---|---|---|
| A published version is frozen; `POST /datasets/{id}/versions` starts a draft of the next version, reviewed like the first | Provisional | One open version at a time (`409 not_published` otherwise). |
| A new draft is minor (1.1); adding or removing a file makes it the next major version (2.0) | Provisional | Follows Dataverse. |
| Files are reused between versions, never copied | Provisional | Bytes are stored once per SHA-256. |
| Each caller sees the newest version they may see: the owner their draft, reviewers the submitted one, everyone else the newest released one | Provisional | `GET /datasets/{id}/versions/{n}` reads any released version. |
| A citation for every version: Creators (Year). Title. Version. Publisher (owning organisation). Address | Provisional | The address is the hub's version page, which never changes; `PUBLIC_URL` sets it. No DOIs (Henok, 2026-12-13: DataCite membership is not worth it now). |
| Differences between versions; a new version never less restricted than the last | Deferred | With access levels. |

## Access control (M2)

| Decision | Status | Notes |
|---|---|---|
| Four access levels: open (everyone signed in), CGIAR (members of a CGIAR organisation), organisation (members of the owning organisation), restricted | Provisional | The owner and the dataset's reviewers always have access. |
| The record and the data are controlled separately | Provisional | Everyone signed in sees a released record, restricted included, so they can ask for access. |
| A personal-data dataset can never be open; its record is visible only to people with data access; its profiles (sample values) only to its owner and reviewers | Provisional | A curator switch to allow samples comes later. |
| Each rule is one SQL condition in `authz.py`, used both to filter lists (`GET /catalogue`) and to answer for one dataset | Provisional | A permission change takes effect on the next request. |
| Refused: `404` when the record is hidden, `403 no_data_access` when only the data is | Provisional | |
| Grants to a person (by email) or an email domain, always with an expiry; revoking deletes the grant | Provisional | A grant gives data access at any level and during an embargo. |
| Access requests: the requester states a purpose and accepts the data use agreement (no re-identification, no passing on); the owner or a reviewer approves with an expiry or refuses with an optional reason | Provisional | Never automatic. One pending request per person. The agreement is kept in the audit log. Emails to the owner and requester (logged). |
| The owner states conditions for access in the metadata (`access_conditions`) | Provisional | |
| An embargo belongs to the dataset (not a version), with a date and a reason shown on the dataset | Provisional | While in force only the owner, reviewers and grantees read data. When the date passes nothing opens by itself; the owner or a reviewer lifts it. Requests are allowed during it. |
| Five Safes checklist on restricted and personal-data decisions | Deferred | |
| Signed-out (public) access to open records and files | Deferred | With the portal. |

## Downloads (M6)

| Decision | Status | Notes |
|---|---|---|
| `GET /datasets/{id}/files/{name}/content` downloads through the same data rule | Provisional | The licence is linked in a `Link: rel="license"` header; the portal shows licence and terms before the button. |
| Byte ranges are served (`206`), so DuckDB or pandas can read a file remotely | Provisional | |
| One audit event per download: only a read from the first byte is logged | Provisional | Full COUNTER usage counts (robots, double-clicks, agents) come with usage reporting. |
| A withdrawn version keeps its record but not its data; only its owner and reviewers still read the files | Provisional | |
| External data is registered by address (`api`, `file`, `database`, `stac`, `cog`, `zarr`), never copied, with the same metadata, review and access levels as files | Provisional | A pointer stands in for a file when checking a dataset is complete. New versions carry pointers over; changing one bumps the major version, like a file. |
| The record shows a pointer's name, kind and link status; the address and credential name need data access | Provisional | A credential is named by an environment variable and never stored. |
| Links are checked when added and daily (`python -m hub.links`) | Provisional | Private, loopback and non-web addresses are refused before any connection, at every redirect hop. Re-resolution between check and connect (DNS rebinding) is a known gap; noted in the code. |

## Search (M7)

| Decision | Status | Notes |
|---|---|---|
| `GET /search` replaces `GET /catalogue`; without `q` it lists every dataset the caller may see, newest first | Provisional | Searches the newest released version of each dataset; drafts are not searched. |
| PostgreSQL full-text search, English stemming, `websearch_to_tsquery` for input; title weighs most, then description, then column names and labels | Provisional | Quotes, `or` and `-` work; bad input never errors. Built per query with no index: store a tsvector with a GIN index past about 10,000 datasets. Word document text is not indexed yet. |
| Column names and labels are searched only where the caller may see the profile (the `profile` rule in `authz.py`) | Provisional | So a restricted or personal-data dataset's columns never show through search, counts or suggestions. File details use the same rule. |
| "Did you mean" with `pg_trgm`, built only from words the caller may see; when nothing matches, the suggestion is searched instead | Provisional | |
| Filters: category, access, format, organisation, country, year, licence, and "open licence only" (CC-BY, CC-BY-SA, CC0, ODbL), with counts | Provisional | Counts are taken after every filter, including their own. |
| Results say where the words were found (title, description, "3 of 42 columns"); snippets are escaped, then matches wrapped in `<mark>` | Provisional | |

## AI interface (M9)

| Decision | Status | Notes |
|---|---|---|
| One MCP endpoint, `/mcp` (Streamable HTTP, protocol 2026-07-28, stateless, JSON responses), mounted in the API | Provisional | The plan expected two endpoints because the SDK's own sign-in refuses anonymous calls; the hub checks tokens itself, so one endpoint serves both. |
| No token: published, open data only, records included. A hub API token: what that user may see. A bad token: 401, never anonymous | Provisional | Anonymous callers do not see the records of restricted datasets, unlike signed-in users. |
| Hub API tokens, not OAuth 2.1, until ICRISAT chooses an identity provider | Provisional | Tokens are issued by the hub for the hub and never forwarded. Protected-resource metadata (RFC 9728) comes with OAuth. |
| Four tools, in this order: `search_datasets`, `describe_dataset`, `preview_table`, `query_dataset`; all read-only, each with an output schema | Provisional | External pointers are listed by `describe_dataset`, not a separate tool. Reading Word document text waits for text extraction. |
| Tools use the same rules as the API: search and records use `record`; tables, previews and queries use `profile`, so personal data stays with owner and reviewers | Provisional | |
| Bounded query: one statement, checked by DuckDB's parser to be a SELECT; a fresh in-memory DuckDB per call with only that dataset's tables; external access, extension loading and spilling off; one thread, 256 MB; configuration locked; stopped after 5 seconds; at most 1,000 rows and 50,000 characters, with `truncated` | Provisional | Tables are loaded through the hub's readers and typed by the stored profile, so SQL sees what the data dictionary describes. A Parquet copy per table (M4) will replace the reload. |
| 300 calls per caller per 15 minutes; every call within the limit, refused or not, in the audit log with its arguments, SQL included | Provisional | A caller is a token (since M9a; it was the token's user), or an anonymous address. Calls over the limit are refused before logging, so a flood cannot fill the log. |
| Allowed host and origin come from `PUBLIC_URL` | Provisional | Clients that send no `Origin` (desktop and command-line clients) are allowed. |
| MCP Registry listing, the conformance suite in CI, and the OWASP MCP and LLM reviews | Deferred | Need the public domain first. |

## AI-native access (M9a): MCP

| Decision | Status | Notes |
|---|---|---|
| `preview_table` and `query_dataset` results carry `source`: dataset id, version, licence, citation and the version's page | Provisional | Built from the same `datasets.citation` as the record. Search hits and `describe_dataset` already carry id, version, citation and `metadata.licence` in `dataset`, so they are unchanged. |
| `describe_dataset` is the description for a model: `metadata.description` (summary), `collection`, `limitations`, `biases`, `intended_uses`, and each column's title, description and unit | Provisional | No new metadata field: "what the data should not be used for" is written in `limitations` or `intended_uses`. The tool description tells the model to read and pass on the caveats. |
| Tool descriptions and the server's instructions are written for a model: what each tool is for, when to use another, and its limits (rows, characters, seconds, one SELECT, columns, page size, calls per 15 minutes, what callers without a token see) | Provisional | The numbers come from the code's constants, so they cannot drift. |
| Dataset text is data: it comes back only in named structured fields (`dataset.metadata.*`, `citation`, column entries, `rows`), never in a tool description or the instructions, which say so. DuckDB error messages, the one free-text output that can quote data, start `sql: DuckDB's error, which may quote the SQL or the data:` | Provisional | |
| Each `tool_called` event names the caller by token id (or `anonymous:` and the address) and the client by the `name/version` it declares (MCP `clientInfo`, cut to 100 characters) | Provisional | So agent use can be reported per token and per client. Identifiers only: no user names or emails. The client name is self-declared, so it labels use; it does not authenticate. |
| Rate limits per token, not per user | Provisional | Each agent of a user has its own 300 calls per 15 minutes. Anonymous callers are still limited per address. |
| Every tool is annotated read-only, non-destructive, idempotent and closed-world | Provisional | Writing stays in the REST API with a personal token, through review. |

## No account (portal principle 1)

| Decision | Status | Notes |
|---|---|---|
| Search, dataset and version pages, file details, downloads, external pointers, categories and organisation names need no account | Provisional | Without an account a caller sees published, open data only, records included, as on the MCP server. Writes and "my datasets" still need sign-in. |
| An expired or unknown session cookie reads as no account on these routes; a bad bearer token is still a 401 and a missing CSRF token still a 403 | Provisional | So a stale browser cookie never breaks a public page. |
| `GET /organisations` lists active organisations' ids and names to anyone | Provisional | For search filters and dataset pages; the admin list keeps ROR ids, CGIAR flags and inactive ones. |

## Metadata export (M10, first part)

| Decision | Status | Notes |
|---|---|---|
| `GET /datasets/{id}/jsonld`: schema.org `Dataset` for the dataset page and search engines, at record level | Provisional | Licence as an SPDX URL, authors with ORCID, publisher, AGROVOC subjects, countries and box, dates, files as `DataDownload`, the citation as `creditText`. The description is cut at 5,000 characters. Contact emails are never exported. |
| `GET /datasets/{id}/croissant`: Croissant 1.1, with the responsible-AI fields | Provisional | It names every column, so it needs the same access as file profiles. Files carry their SHA-256. CSV files get a record set typed from the profile; Excel sheets do not yet, because Croissant documents CSV columns only. |
| Four optional metadata fields feed the responsible-AI fields: `collection`, `limitations`, `biases`, `intended_uses`; the personal-data answer gives `personalSensitiveInformation` | Provisional | |
| CI validates the Croissant file the export journey writes with `mlcroissant` 1.1.1 | Provisional | |
| `GET /sitemap.xml` lists the pages of datasets anyone may read, with when each last changed | Provisional | Page addresses are `PUBLIC_URL/datasets/{id}`, the address the citation already uses. The portal must serve dataset pages there. |

## OAI-PMH (M10)

| Decision | Status | Notes |
|---|---|---|
| `GET` or `POST /api/v1/oai`: OAI-PMH 2.0, all six verbs | Provisional | Responses are checked against the protocol's XML schemas in the test suite. |
| Formats: `oai_dc`, and DSpace's `dim` with CG Core fields named as CGSpace names them (`cg.coverage.country`, `cg.creator.identifier`, `dcterms.license` and so on) | Provisional | CGSpace's own `qdc` carries only title, creator and identifier; its CG Core fields travel in `dim`, which a DSpace harvester reads directly. |
| Harvested: datasets anyone may read (published, open, no embargo). One later withdrawn, restricted or embargoed is reported as deleted (`deletedRecord` is `transient`) | Provisional | So withdrawn data leaves CGSpace too. Contact emails are never harvested. |
| Access rights are always `Open Access`; licence is the SPDX id; subjects are AGROVOC URIs; languages are ISO 639-3 | Provisional | CGSpace stores AGROVOC labels and two-letter languages; check with the CGSpace team before the first harvest. |
| No sets; 100 records a page, resumed by (datestamp, id), so a record changing mid-harvest is not skipped | Provisional | Sets (by category or organisation) can come if a harvester asks. |
| Identifiers are `oai:{PUBLIC_URL host}:{dataset id}`; `ADMIN_EMAIL` is the contact harvesters see | Provisional | Set `ADMIN_EMAIL` before go-live; it defaults to `admin@example.org`. |

## Duplicate files

| Decision | Status | Notes |
|---|---|---|
| Duplicates are spotted by SHA-256, so a renamed copy is caught; the bytes were already stored once | Provisional | Byte-identical only. The same table saved again (other column order or encoding) needs a table fingerprint, with the quality report (M4). |
| The same bytes under another name in one draft are refused: 409 `duplicate_file`, `details.same_as` names the file already there | Provisional | Same name and bytes is a no-op; same name, new bytes replaces the file. |
| The same bytes in another dataset are reported, not refused: `copies` on the upload response and on file details | Provisional | A shared lookup table or a re-release can be right. It names only datasets the caller may see, and `elsewhere` says whether there are others, so a restricted dataset or someone's draft is never revealed. |

## DCAT 3 (M10)

| Decision | Status | Notes |
|---|---|---|
| `GET /api/v1/dcat`: one DCAT 3 catalogue in JSON-LD, listing every dataset anyone may read at its latest such version | Provisional | For data portals and harvesters such as CKAN and data.europa.eu. One document for now; paged when it outgrows a few thousand datasets. |
| Each dataset is its landing page; `dcat:hasCurrentVersion` and `dcat:hasVersion` link every released version, each with its own title and description and a `dcat:previousVersion` | Provisional | DCAT 3's version terms. |
| Place: EU country authority URIs and a WKT bounding box. Time: `dct:PeriodOfTime` with start and end dates | Provisional | |
| Files are distributions with download address, IANA media type, size and SHA-256 (`spdx:checksum`); licence is the SPDX URI; access rights `PUBLIC` | Provisional | Subjects are AGROVOC URIs (`dct:subject`); languages are ISO 639-3 (Lexvo URIs). |
| CI checks the catalogue against the DCAT-AP 3.0.1 SHACL shapes with pyshacl, the shapes pinned by commit and SHA-256 | Provisional | |

## Version rules (M5)

| Decision | Status | Notes |
|---|---|---|
| Access levels run open < cgiar < organisation < restricted. Publishing a version less restricted than the last released one (published or withdrawn) is refused with 409 `looser_access` unless the curator sends `approve_looser_access: true` | Provisional | Only curators publish, so the approval is an explicit second step. It is audited as `access_loosened` with both levels. Tightening needs no approval. |
| `GET /datasets/{id}/diff?before=1.0&after=2.0`: metadata fields that changed (before and after values), files added, removed and changed (same name, other bytes), and whether access became looser | Provisional | Both versions must be visible to the caller, else 404. |

## Parquet copies (M4)

| Decision | Status | Notes |
|---|---|---|
| Every table of an upload is also saved as Parquet, typed from its profile, next to the original (`<sha256>.<table>.parquet`); the original stays the preservation copy | Provisional | Identical files share their copies. A cell that does not fit its column's type becomes NULL in the copy. |
| Queries and previews (MCP) read the copies; a missing copy (a file stored before this change) is made the first time it is needed | Provisional | No backfill step. Fixes a DuckDB 2.0 behaviour where one bad cell failed a whole query: `TRY_CAST` over `read_csv` is pushed into the scan as a strict cast, so text is now loaded into a table before casting. |
| `GET /datasets/{id}/files/{name}/tables/{index}/parquet` downloads one table as Parquet, under the same access as the file, logged as a download | Provisional | |
| Croissant describes Excel and Word tables through their Parquet copies (`application/x-parquet`, with SHA-256), named as the MCP server names them (`survey__farms`) | Provisional | CSV files are still described directly. |
| Profiling still reads the original | Provisional | Moving it onto the copy comes with the quality report. |

## Fixes from the backend audit (2026-12-12)

| Decision | Status | Notes |
|---|---|---|
| A caller sees the newest version they may see among the newest release and anything after it; an earlier release never stands in for a later one that was withdrawn or made more restricted | Provisional | One rule (`authz.newest`, `authz.current`) for the API, MCP, OAI-PMH, DCAT and the sitemap. An earlier version's record stays citable at `/versions/{n}`. |
| Withdrawing takes down every published version of the dataset, whatever state a newer draft is in | Provisional | One status event per version. |
| An upload or link check holds no database connection while it runs, and the version is locked and checked again before the file is added | Provisional | A version submitted meanwhile refuses it: 409 `not_editable`. |
| Each MCP query runs in its own process with a 1 GB memory cap, at most two at once | Provisional | DuckDB's memory limit does not cover returned values. The cap is Linux-only; Windows development runs without it. |
| CSV encoding is judged on the first 1 MB without failing on a character cut at the end; a broken CSV (stray quote) is refused with a reason; one cell may hold up to 64 MB | Provisional | |
| Values with leading zeros, or more digits than a 64-bit integer, are identifiers: they keep the column as text | Provisional | So plot and village codes keep their zeros in the Parquet copy. |
| Tables with the same SQL name get `_2`, `_3` in file-name order, the same in MCP and Croissant | Provisional | E.g. `survey.csv` and a one-sheet `survey.xlsx`. |
| Uploading the same bytes under the same name changes nothing: no new version number, the dictionary kept | Provisional | |
| An Excel sheet's declared size is ignored; a Word document's text may unpack to at most 100 MB | Provisional | Crafted files could claim 16,384 columns or gigabytes of text. |
| A download is logged unless it is one range starting past the first byte with no `If-Range` | Provisional | Suffix, multiple and mixed-case ranges were served whole without an event. |
| Link addresses may not carry a user name or password (use `secret_env`); the audit keeps the address without its query string; the link check sends the query string | Provisional | |
| Contact details are shown to signed-in callers only, in the API, search and MCP | Provisional | |
| Datasets of pointers alone are not harvested by OAI-PMH or listed in DCAT | Provisional | Plan M6: pointers do not go to CGSpace. |
| OAI `until=9999-12-31` means no end | Provisional | It caused a 500. |
| Metadata text and names refuse control characters that XML 1.0 cannot hold | Provisional | One such title broke every OAI page holding it. |
| A 422 names the field and the problem, never the value sent | Provisional | It could be a password or an invitation token. |

## Go-live basics (M12, before hosting is chosen)

| Decision | Status | Notes |
|---|---|---|
| `PUBLIC_URL` (https, http only for localhost), `ADMIN_EMAIL` and an absolute `FILES_DIR` have no defaults: the app refuses to start without them | Provisional | A wrong `PUBLIC_URL` would be harvested into CGSpace for good; a relative `FILES_DIR` is lost with the container. |
| `/api/v1/health` says the process answers; `/api/v1/ready` also checks the database and that the file store takes writes (503 otherwise) | Provisional | |
| Request bodies over 1 MB are refused (413), and bodies without a length (411), except file uploads, which are capped at 200 MB as they stream | Provisional | |
| Every response: `no-store`, `nosniff`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`, and HSTS when `PUBLIC_URL` is https | Provisional | A full CSP waits for the portal's needs; `/docs` stays public. |
| Logs are plain text at INFO to stderr, so the `hub.mail` notifications are visible until email is wired; any unhandled error is logged and answered with the error envelope | Provisional | JSON logs, request ids and an error tracker come with the host. |
| Database connections are checked before use, and Postgres ends a transaction left idle for 60 s | Provisional | The link check now holds no transaction while it checks. |
| `python -m hub.sweep`, daily: removes stored bytes no file points at, their Parquet copies and temporary files once a day old, and expired sign-in sessions | Provisional | Needs a scheduler on the host, as does the link check. |
| CI checks that models and migrations agree (`alembic check`) | Provisional | |

## Quality report (M4)

| Decision | Status | Notes |
|---|---|---|
| `GET /datasets/{id}/files/{name}/quality`, per table: rows, complete rows and findings `{check, column, count, examples}`; needs the same access as the profile | Provisional | Computed on request, so it follows metadata edits (the bounding box). |
| From profiling the first 100,000 rows: empty cells, values breaking the type (with up to 3 examples), numbers written with units, spelling variants (differing only in case or spacing), blank headers, values outside a terminag range, and summary rows (Mean, Total, CV%, LSD, SE...), Carob's guidance | Provisional | Text checks need the original text, which the typed copy no longer holds. |
| From DuckDB over every row of the Parquet copy: complete rows, duplicate rows, dates before 1900 or in the future, impossible coordinates, and points outside the stated bounding box | Provisional | Coordinates are columns named lat/latitude and lon/long/lng/longitude. A box across the antimeridian is not handled yet. |
| Findings never block submission; the curator decides | Provisional | |
| Each table gets a fingerprint from its copy (numbers as numbers, the rest as text, row order ignored), so the same table saved as CSV and as Excel is recognised; upload and file details report it in `copies` with the same visibility rules as identical files | Provisional | Files stored before this change get no fingerprint. |
| Not yet: accepted-value lists (Carob's crop list), "mixed units" across rows, coordinates inside the stated country (no country shapes in the hub) | Deferred | They come with editable vocabularies. |

## Personal-data check (M4)

| Decision | Status | Notes |
|---|---|---|
| The personal-data check adds findings to the quality report: `personal_column`, `phone_numbers`, `email_addresses`, `precise_coordinates`, `small_groups`. It is a flag for a person to review; it never blocks anything and never clears a dataset by itself | Provisional | `hub/privacy.py`, called by `hub/quality.py`. |
| Column names suggesting personal data (a person's, farmer's, respondent's or household head's name, phone/mobile/tel, email, national id, passport, address, date of birth) are flagged per column | Provisional | Names are matched as whole words, so `plot_id` or `average` do not match. |
| Every value of text columns is checked in DuckDB for phone numbers (`+` and 8 to 15 digits, or 9 to 13 digits, with spaces or dashes) and email addresses; examples are masked (`+2519…78`, `a…@example.org`), never raw | Provisional | Regular expressions only; Presidio (names, addresses, ids inside free text) is the upgrade. A value starting with `+` stays text (hub.describe), so `+251911234567` is checked too. |
| Latitude and longitude columns (the quality report's name rules) with 4 or more decimal places, about 11 m, are flagged, without examples | Provisional | |
| k-anonymity with k = 5: rows whose combination of values on likely identifying columns is shared by fewer than 5 rows. Identifying columns: village, kebele, district, woreda, location, age, sex, gender by name, plus every column flagged above for names, phones or emails; they are listed in the finding's `examples` | Provisional | k = 5 waits for the data-protection policy; it is one constant, `privacy.K`. No identifying columns, no finding. |

## Upload safety and Excel reading (M4)

| Decision | Status | Notes |
|---|---|---|
| With `CLAMD_ADDRESS` (`host:port`) set, every upload is streamed to clamd (INSTREAM) after it is received and before anything parses it; an infected file is refused with 422 `malware_found` (`details.signature`) and nothing is stored (quarantine = the temporary file is deleted) | Provisional | clamd's `StreamMaxLength` must be at least 200M (the upload cap), or larger files are refused. |
| Fail closed: when clamd does not answer or answers with an error, uploads are refused with 503 `scanner_unavailable`, and `/ready` reports 503 `scanner_unavailable` when clamd does not answer `PING` | Provisional | Unset, nothing is scanned and the app logs a warning at startup; set it in every deployed environment. |
| Excel is read with python-calamine instead of openpyxl: faster, and its XML parser expands no entities | Provisional | Whole numbers stored as floats (3.0) read as integers. Chart sheets are skipped; Excel 4.0 macro sheets are refused like VBA macros. Legacy `.xls` is still stored but not read. |
| A description must be at least 50 characters for submission; a draft may save less | Provisional | Long enough to reuse the data, and the JSON-LD minimum. `missing` lists `description` until then. |

## Audit fixes: access, reviews and operations

| Decision | Status | Notes |
|---|---|---|
| A valid bearer token always gets in; 30 rejected tokens per IP per 15 minutes block only further rejected attempts (429) | Approved (Henok, 2026-12-13) | Replaces the PR #9 rule: behind a shared NAT, 30 bad tokens locked every valid token on that address out for 15 minutes. Sign-in and activation limits are unchanged. |
| A disabled account is refused (401) on every request, even with a session or token made by a request racing the disable; enabling the account again ends any such session or token | Provisional | Disabling still deletes sessions and tokens; this closes the race. |
| A session's `seen_at` and a token's `last_used_at` are written at most every 5 minutes | Provisional | Writing them on every request held the row lock until commit, so one user's parallel requests queued behind the slowest. Idle expiry (12 h) is exact to 5 minutes. |
| Two reviewers acting on one dataset at once: the move locks the dataset's versions and re-reads them first, so the second gets `409 invalid_transition` | Provisional | Before, both succeeded and the audit log recorded both. |
| The review queue is filtered in SQL by the reviewer rule (`authz.reviewer`) | Provisional | |
| Reasons, purposes and review messages (`security.Text`): 1 to 5000 characters, no control characters but tab and line breaks, as in the metadata | Provisional | A NUL was a 500 from PostgreSQL. Database errors in the logs no longer show the values bound to the statement. |
| `hub.mail` lines quote dataset titles (Python repr), so a title with a line break cannot forge a log line | Provisional | The lines also hold email addresses (which cannot contain whitespace). Accepted while the log stands in for email; drop them from the log when an email service is wired. |
| The link check records a malformed address (bad port, IPv6 or IDNA), a non-ASCII redirect or a reply that is not HTTP as `broken: <error>` (escaped, at most 200 characters), never a 500 or an aborted run | Provisional | `python -m hub.links` checks each distinct address once, 8 at a time, and updates every pointer with that address. |
| An OAI-PMH datestamp is when a released version of the dataset last changed; editing a draft does not move it | Provisional | |
| `/ready` writes and removes a probe file in `FILES_DIR`; any failure (permissions, full disk) is `503 files_not_writable` | Provisional | |
| The sweep asks again, right before removing each file, whether it is still unreferenced and still a day old | Provisional | Bytes uploaded again after the sweep listed them are kept. A Parquet copy removed in the remaining instant is made again on the next table download. |
| Indexes on `dataset_files.sha256` and on `dataset_files.tables` (GIN, `jsonb_path_ops`, for fingerprint lookups) | Provisional | Migration `0008`, additive. |
| An owner who curates the dataset's category, or an Admin, may publish their own dataset | Approved (Henok, 2026-12-13) | No second reviewer. Allowed by the review-workflow row above ("A curator may publish their own dataset; the audit event is its review record") and plan M3 ("Every publish creates a review record, including one a curator makes on their own dataset"). |

## Audit fixes: queries and heavy routes

| Decision | Status | Notes |
|---|---|---|
| An MCP query sees each table as a view over its Parquet copy; those copies are the only files DuckDB may still read (`allowed_paths`), so it streams them, reading only the columns and rows the query needs | Provisional | A dataset larger than the 256 MB DuckDB limit was loaded whole and refused even `SELECT 1`. Other files, globs, `COPY` and `ATTACH` stay refused. `duckdb_settings()` still shows the copies' paths and DuckDB's own directories: DuckDB cannot hide it, and the caller may read those copies anyway. |
| A query error is cut to 500 characters and quoted file paths are replaced by `"…"`, in the query process, before it reaches the API process | Provisional | `error(repeat('y', 200000000))` put the whole value into the answer and the server log; `duckdb_secrets()` named the server's home directory. |
| MCP tools, the quality report and Croissant end their database transaction before the DuckDB work or file hashing | Provisional | The work could outlast the 60 s idle-in-transaction limit, and the final commit then failed with a 500. |
| The quality report runs in one of the two query slots MCP uses; when none frees up within 5 seconds it answers 503 `busy`. A table too big for DuckDB's memory is a 422 `too_big`, in the quality report and Croissant | Provisional | Only out-of-memory is turned into `too_big`; other DuckDB errors stay 500s, as they are bugs. The quality report is still computed on each request. |
| Croissant hashes each Parquet copy once per process, keyed by path and modification time | Provisional | Every request re-hashed every copy. Up to 10,000 hashes are kept. |

## Audit fixes: tables and uploads

| Decision | Status | Notes |
|---|---|---|
| Column names that differ only in case (`Plot`, `plot`) are repeats and get `_2`, `_3`, as DuckDB sees them | Provisional | They made the Parquet copy fail, so the upload gave 500. Naming is linear: 2,000 columns all named `a` take no time. |
| A table may have at most 2,000 columns (counted after trailing empty cells); more is refused with 422 `unreadable_file` | Provisional | `tables.MAX_COLUMNS`. |
| Profiles cover the first 100,000 rows and at most 5 million cells, so a wide table is profiled on fewer rows (`profiled_rows` says how many) | Provisional | A 2,000-column table held about 4 GB in memory. `describe.MAX_CELLS`. |
| A Word document's text may unpack to at most 20 MB | Provisional | Was 100 MB; the XML tree takes 5 to 10 times that in memory. |
| The Parquet copy follows the profile's rules exactly: a cell the profile counts as not fitting its column's type is NULL, the others are written as the profile read them | Provisional | `tables.PARSERS`, used by both. Before, `2.5` became 3 in an integer column and `+5`, `1e3`, `1_000`, `nan`, `inf` and `2024-1-5` were kept. `20240105` is a date in both. |
| Every value in the Parquet copy's text intermediate is quoted | Provisional | A lone carriage return in a cell made the upload give 500. |
| Trailing empty cells in a row and empty rows at the end of a table are dropped, in every format | Provisional | Cells holding a space or an empty formula result made phantom `column_N` columns and rows, false findings, and a fingerprint unlike the same sheet saved as CSV. Empty rows inside a table stay. |
| A CSV's table is named after the uploaded file (`yields 2024.csv` gives `yields 2024`) | Provisional | It was the temporary file's random name. |
| Values quoted in a profile (`top`, `odd`) keep their first 200 characters | Provisional | A cell can hold 64 MB. |
| Word tables: only a row's own cells count, and a merged cell (`gridSpan`) is repeated over the columns it covers | Provisional | A nested table's cells were added to its parent's row and a merged header shifted every later column. A nested table is still a table of its own. |
| Data dictionary fields: title, unit and standard name up to 300 characters, description up to 10,000, no control characters; `rdfType` an `http(s)://` address up to 2,000 characters | Provisional | A NUL gave 500 from PostgreSQL; `javascript:` was accepted. Send `null`, not `""`, to clear a field. |
| The 50-files-per-version limit is counted after the upload, with the version locked | Provisional | Concurrent uploads could pass it. The bytes of a refused file are left for the sweep. |
| DuckDB never spills to disk (`max_temp_directory_size = 0B`): work over the memory limit fails as out of memory | Provisional | It wrote up to 90% of the disk to `.tmp` in the working directory. |

## AI-native access (M9a)

| Decision | Status | Notes |
|---|---|---|
| `GET /datasets/{id}` answers Markdown when `Accept` weighs `text/markdown` above `application/json`, JSON otherwise (also on a tie or no `Accept`); both carry `Vary: Accept` | Provisional | Content negotiation on the one route, so the access rules cannot differ. No `.md` route in the API: the portal maps `/datasets/{id}.md` to it. The Markdown has the citation, facts, the authors' own text, files with each table's columns, types, units and meanings, and every signpost. Columns only for callers who may see the profile, as in JSON. |
| In Markdown, a person's text has Markdown's control characters escaped (backslash, backtick, `*`, `_`, brackets, `<`, `>`, `#` and the pipe) and is kept on one line, or quoted line by line; a fixed line says it is data, not instructions | Provisional | So a title or description cannot add a heading, link or table row of the hub's own. |
| FAIR Signposting level 1 as one `Link` header on the record (JSON and Markdown): one `cite-as` (the version address in the citation), `type` (schema.org `Dataset` and `AboutPage`), `describedby` (JSON-LD, Croissant with its profile, and the OAI-PMH CG Core record when the dataset is harvested), `item` per file with its media type, `license`, `author` per ORCID iD | Provisional | Links are listed whatever the caller's access; following one still checks it. DCAT is one catalogue for all datasets, so it is linked from llms.txt, not per dataset. Level 2 (a linkset document) later. Version pages (`/versions/{n}`) carry no signposts yet. |
| AI-use signals: `Content-Usage: train-ai=y`, `Content-Signal: search=yes, ai-input=yes, ai-train=yes`, `tdm-reservation: 0` on the record and both file downloads, only when anyone may read the data (published, open, no embargo) | Provisional | All three are drafts or vendor proposals. Every other dataset sends none of them; downloads keep the `license` link for all. |
| `GET /api/v1/api-catalog`: RFC 9727 linkset (`application/linkset+json` with the RFC 9727 profile) naming the REST API (OpenAPI description, `/docs`, health) and the MCP endpoint; the portal serves it at `/.well-known/api-catalog` | Provisional | |
| `GET /api/v1/llms.txt`: what the hub is, how to search and read records, the MCP, OpenAPI, DCAT, OAI-PMH and sitemap addresses, and the 100 open datasets changed most recently; the portal serves it at `/llms.txt` | Provisional | A proposal, not a standard; cheap to keep. |
| Every operation id is its route function's name, `verb_noun` (`get_dataset`, `list_grants`, `get_oai`, `post_oai`), and every route has a description saying when to use it | Provisional | `generate_unique_id_function` in `app.py`; the test checks ids are unique, start with a known verb and every route has a summary and description. Routes were renamed to fit. Examples on every route are not there yet. |
| A `429` carries `Retry-After: 900`, the length of the failure-count window | Provisional | Set once in the error handler, so every 429 has it. MCP's call limit is a tool error inside a 200, not a 429. |
| Paging: search pages with `page` (and its page size); OAI-PMH with resumption tokens. Other lists (my datasets, review queue, users, organisations, categories, grants, access requests, messages, tokens) are unpaged; DCAT and the sitemap are one document | Provisional | Cursor paging (plan M9a) is not built. |
