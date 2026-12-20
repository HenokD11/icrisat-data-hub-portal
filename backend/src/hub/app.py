"""The API: routers, one error envelope {"error": {"code": ...}}, bodies bounded before they are
read, and the same protective headers on every response.

ponytail: plain-text logs to stderr, no request ids or error tracker; add them with the host.
"""

import logging
import os
import re
import tempfile
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from starlette.exceptions import HTTPException
from starlette.routing import Route

from hub import (
    admin,
    agents,
    audit,
    auth,
    catalogue,
    croissant,
    dcat,
    discovery,
    drafts,
    export,
    files,
    grants,
    links,
    mcp_server,
    oai,
    organisations,
    quality,
    reviews,
    scan,
    search,
    versions,
    vocab,
)
from hub.db import DB
from hub.duplicates import DuplicateFileError
from hub.settings import settings
from hub.tables import UnreadableError

settings()  # fail at startup, not on the first request, when the environment is incomplete
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("hub")
if settings().clamd_address == "off":
    log.warning("CLAMD_ADDRESS is off: uploads are not scanned for malware")

BODY = 1024**2  # any request body but a file upload, which hub.files caps as it streams
UPLOAD = re.compile(r"/api/v1/datasets/[^/]+/draft/files/[^/]+")
HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "frame-ancestors 'none'",  # /docs still loads its scripts
} | (
    {"Strict-Transport-Security": "max-age=31536000"}
    if settings().public_url.startswith("https://")
    else {}
)

app = FastAPI(
    title="ICRISAT Data Hub API",
    lifespan=mcp_server.lifespan,
    generate_unique_id_function=lambda route: route.name,  # verb_noun, for agent tools
)
app.router.routes.append(Route("/mcp", mcp_server.Endpoint()))  # an ASGI app: every method
for module in (
    auth,
    admin,
    organisations,
    catalogue,
    drafts,
    agents,
    discovery,
    dcat,
    export,
    croissant,
    oai,
    files,
    quality,
    reviews,
    versions,
    vocab,
    grants,
    links,
    search,
):
    app.include_router(module.router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["Health"])
def get_health() -> dict[str, str]:
    """The process answers: for restarts."""
    return {"status": "ok"}


@app.get("/api/v1/ready", tags=["Health"], response_model=None)
def get_readiness(db: DB) -> dict[str, str] | JSONResponse:
    """The database answers, the file store takes writes and clamd (if set) answers: for the
    load balancer."""
    try:
        db.execute(text("SELECT 1"))
    except OperationalError:
        return _error(503, "database_unavailable")
    if not _writable():
        return _error(503, "files_not_writable")
    if not scan.answers():
        return _error(503, "scanner_unavailable")
    return {"status": "ready"}


def _writable() -> bool:
    """A probe file is written and removed: permissions alone pass on a full disk."""
    root = settings().files_dir
    try:
        root.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryFile(suffix=".part", dir=root) as probe:
            probe.write(b"ready")
            probe.flush()
            os.fsync(probe.fileno())
    except OSError:
        return False
    return True


def _too_big(request: Request) -> JSONResponse | None:
    if request.method == "PUT" and UPLOAD.fullmatch(request.url.path):
        return None
    length = request.headers.get("content-length")
    if length is None and "transfer-encoding" in request.headers:
        return _error(411, "length_required")
    return _error(413, "too_large") if length and int(length) > BODY else None


@app.middleware("http")
async def guard(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    response = _too_big(request) or await call_next(request)
    response.headers.update(HEADERS)
    return response


def _error(status: int, code: str, details: object = None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "details": jsonable_encoder(details)}}, status)


@app.exception_handler(HTTPException)
def http_error(_: Request, exc: HTTPException) -> JSONResponse:
    """A 429 says when to try again: the end of the failure-count window, at most. A 503 we
    raise names what is unavailable; only a 500 hides its detail."""
    code = exc.detail if exc.status_code != 500 else "server_error"  # noqa: PLR2004
    response = _error(exc.status_code, str(code))
    if exc.status_code == 429:  # noqa: PLR2004
        response.headers["Retry-After"] = str(int(audit.WINDOW.total_seconds()))
    return response


@app.exception_handler(UnreadableError)
def unreadable(_: Request, exc: UnreadableError) -> JSONResponse:
    return _error(422, "unreadable_file", str(exc))


@app.exception_handler(scan.MalwareFoundError)
def malware_found(_: Request, exc: scan.MalwareFoundError) -> JSONResponse:
    log.warning("malware found: %s", exc)  # the signature stays here, never with the uploader
    return _error(422, "malware_found")


@app.exception_handler(scan.ScannerUnavailableError)
def scanner_unavailable(_: Request, exc: scan.ScannerUnavailableError) -> JSONResponse:
    log.error("malware scanner unavailable: %s", exc)
    return _error(503, "scanner_unavailable")


@app.exception_handler(DuplicateFileError)
def duplicate_file(_: Request, exc: DuplicateFileError) -> JSONResponse:
    return _error(409, "duplicate_file", {"same_as": exc.same_as})


@app.exception_handler(RequestValidationError)
def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    keep = ("type", "loc", "msg")  # never the input: it may be a password or a token
    return _error(422, "validation_error", [{k: e[k] for k in keep} for e in exc.errors()])


@app.exception_handler(Exception)
def server_error(_: Request, exc: Exception) -> JSONResponse:
    log.error("unhandled", exc_info=exc)
    return _error(500, "server_error")


@app.exception_handler(IntegrityError)
def integrity_error(_: Request, __: IntegrityError) -> JSONResponse:
    """Unique names, emails, domains and ROR ids: the database is the single check."""
    return _error(409, "conflict")
