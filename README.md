<p align="left"><img src="docs/assets/icrisat-logo.png" alt="ICRISAT" height="64" /></p>

# ICRISAT-ET AgroData Hub

**ICRISAT Ethiopia's centralized, FAIR-compliant research data repository and AI-ready API for soil, climate,
cropping system, and agronomic data, hosted at <https://dst.icrisat.org/>.**

The ICRISAT-ET AgroData Hub lets research teams share datasets, lets curators review them before
release, and lets people and AI tools discover, preview, query and download them — each dataset
under its own access level. It is built and maintained by the International Crops Research
Institute for the Semi-Arid Tropics (ICRISAT).

## Live services

| Service | URL |
|---|---|
| Web portal | <https://dst.icrisat.org/> |
| REST API documentation (OpenAPI / Swagger UI) | <https://dst.icrisat.org/docs> |
| DCAT 3 catalogue | <https://dst.icrisat.org/api/v1/dcat> |
| OAI-PMH 2.0 harvesting endpoint (Dublin Core and CG Core) | <https://dst.icrisat.org/api/v1/oai> |
| Read-only MCP server for AI tools | <https://dst.icrisat.org/mcp> |

Finding data needs no account: anyone can search, open dataset pages, and read or download
published open datasets.

## Key capabilities

- **Access tiers.** Every dataset has an access level — *open* (anyone), *CGIAR* (members of a
  CGIAR organisation), *organisation* (members of the owning organisation) or *restricted*
  (only people granted access). Users have roles — Contributor, Curator (per category) and
  Admin. Grants, access requests with a data use agreement, and embargoes control who can read
  what, and each rule is enforced once, in the database queries.
- **Automated tabular profiling.** Uploaded CSV, Excel and Word tables are converted to typed
  Parquet copies and profiled column by column. The hub drafts a data dictionary as a
  Frictionless Table Schema and suggests standard variable names, units and ranges from
  Carob's terminag vocabulary. Dataset subjects are AGROVOC concepts.
- **Quality and privacy checks.** A quality report per table flags empty cells, type
  mismatches, numbers written with units, spelling variants, blank headers, values outside a
  reference range and summary rows. A personal-data check looks for identifying column names,
  phone and email values, precise coordinates and small groups (k-anonymity). Duplicate files
  and tables are detected by SHA-256 and content fingerprints.
- **Malware scanning.** Every upload is scanned by ClamAV (clamd) before it is read; if the
  scanner does not answer, the upload is refused.
- **Curator review workflow.** Draft → submitted → returned or published, with a review thread
  between contributor and curator, and withdrawal that leaves a tombstone record. Published
  datasets can get new versions while earlier versions stay readable. Every change is recorded
  in an append-only audit log.
- **FAIR discovery and machine-readable metadata.** FAIR Signposting `Link` headers,
  schema.org JSON-LD (`Dataset`) on each dataset page, Croissant 1.1 metadata with
  responsible-AI fields, a DCAT 3 catalogue, OAI-PMH 2.0 harvesting for repositories such as
  CGSpace, citations, and a sitemap.
- **AI-ready access.** A read-only MCP server with four tools (search datasets, describe a
  dataset, preview a table, run a bounded SQL query) over Streamable HTTP. Anonymous callers
  see released open data only; a personal API token gives an AI client what its owner may read.
  Bounded queries run as a single SELECT in a locked-down, in-memory DuckDB. Datasets can also
  be read as Markdown, and the site publishes `llms.txt` and an RFC 9727 API catalogue.

## Tech stack

| Layer | Technology |
|---|---|
| API | Python, FastAPI, synchronous SQLAlchemy 2, Alembic |
| Database | PostgreSQL 18 |
| Tabular data | DuckDB over Parquet copies of each table |
| Malware scanning | ClamAV (clamd) |
| Portal | React Router (framework mode, server-rendered), TypeScript, Node.js |
| CI | GitHub Actions for backend and frontend |

## Repository layout

| Path | Contents |
|---|---|
| `backend/` | The FastAPI API, database models and migrations, access and review rules, profiling, quality and privacy checks, DCAT, OAI-PMH, Croissant and the MCP server. See [`backend/README.md`](backend/README.md). |
| `backend/scripts/` | Local database setup script (`setup_local_db.ps1`). |
| `frontend/` | The web portal. See [`frontend/README.md`](frontend/README.md). |
| `docs/` | Decision register ([`docs/DECISIONS.md`](docs/DECISIONS.md)) and the portal's contract with the API ([`docs/PORTAL.md`](docs/PORTAL.md)). |
| `.github/workflows/` | CI workflows for the backend and frontend. |

## Local development

**Backend** (needs Python with [uv](https://docs.astral.sh/uv/), PostgreSQL 18 and, unless
scanning is turned off for development, ClamAV):

```bash
cd backend
# create backend/.env with DATABASE_URL, HUB_AUTH_SECRET, PUBLIC_URL, ADMIN_EMAIL, FILES_DIR
# and CLAMD_ADDRESS — see backend/README.md for each variable
uv sync
uv run alembic upgrade head
uv run uvicorn hub.app:app --reload
uv run python -m hub.cli bootstrap-admin you@icrisat.org "Your Name"
```

**Frontend** (needs Node.js 24 and the API running on `http://localhost:8000`):

```bash
cd frontend
npm ci
npm run dev        # http://localhost:5173, proxies /api/v1 and /mcp to the API
```

Setup, configuration, tests, deployment and the API contract are described in
[`backend/README.md`](backend/README.md), [`frontend/README.md`](frontend/README.md) and
[`docs/PORTAL.md`](docs/PORTAL.md).

## About this repository

This is a public snapshot of the ICRISAT-ET AgroData Hub source code, published as a single commit.
