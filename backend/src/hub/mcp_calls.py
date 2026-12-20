"""Who is calling the MCP server, what they may read, and what to cite (plan M9, M9a).

A token caller is its token, so each agent has its own rate limit and its own lines in the audit
log; an anonymous caller is its address. The client's declared name and version (MCP
`clientInfo`) are logged with each call, so agent use can be reported separately.
"""

from collections.abc import Generator
from contextlib import contextmanager
from typing import Any, NamedTuple
from uuid import UUID

from mcp.server.mcpserver import Context
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.requests import Request

from hub import audit
from hub.authz import Who, allows, newest, profile, who
from hub.datasets import citation, files_of, label, page_url
from hub.db import engine
from hub.metadata import Licence, Metadata
from hub.models import ApiToken, Dataset, DatasetFile, DatasetVersion, Organisation, User
from hub.parquet import kind_of
from hub.query import QueryOut, sql_names
from hub.security import by_token, client_ip, keyed
from hub.tables import READERS

CALLS = 300  # per caller per audit.WINDOW
CLIENT = 100  # characters kept of the client's declared name and version
USER, TOKEN = "hub.user_id", "hub.token_id"  # where the checked token travels in the ASGI scope


class Source(BaseModel):
    """What to cite with an answer drawn from these rows."""

    dataset_id: UUID
    version: str
    licence: Licence | None
    citation: str
    url: str  # the version's page


class Answer(QueryOut):
    source: Source


class Caller(NamedTuple):
    user_id: UUID | None
    key: str  # the token id, or "anonymous:" and the address
    client: str | None  # "name/version", as the client declares itself


def _caller(ctx: Context[Any, Any]) -> Caller:
    sent = ctx.request_context.request
    if not isinstance(sent, Request):
        raise ToolError("this server answers over HTTP only")
    request = Request(sent.scope)
    token: UUID | None = request.scope.get(TOKEN)
    params = ctx.request_context.session.client_params
    info = params.client_info if params else None
    return Caller(
        request.scope.get(USER),
        str(token) if token else f"anonymous:{client_ip(request)}",
        f"{info.name}/{info.version}"[:CLIENT] if info else None,
    )


@contextmanager
def call(ctx: Context[Any, Any], tool: str, **arguments: object) -> Generator[tuple[Session, Who]]:
    """Rate-limit and log the call, then open a session as the caller."""
    caller = _caller(ctx)
    with Session(engine()) as db:
        if audit.recent(db, audit.ToolCalled, caller=caller.key) >= CALLS:
            raise ToolError("too many calls: wait 15 minutes")
        text = {k: str(v) for k, v in arguments.items() if v is not None}
        event = audit.ToolCalled(tool=tool, caller=caller.key, client=caller.client, arguments=text)
        audit.record(db, caller.user_id, event)
        db.commit()
        user = db.get(User, caller.user_id) if caller.user_id else None
        yield db, who(db, user)


def seen(db: Session, w: Who, dataset_id: UUID) -> tuple[Dataset, DatasetVersion]:
    found = newest(db, w, dataset_id)
    if found is None:
        raise ToolError("dataset_id: no dataset with this id that you may see")
    return found


Named = list[tuple[DatasetFile, list[str]]]  # each readable file and its tables' SQL names


def sources(db: Session, version: DatasetVersion) -> Named:
    files = files_of(db, version)  # by name, as Croissant numbers them
    every = zip(files, sql_names(files), strict=True)
    return [(file, names) for file, names in every if kind_of(file.name) in READERS]


def readable(db: Session, w: Who, dataset_id: UUID) -> tuple[Named, Source]:
    dataset, version = seen(db, w, dataset_id)
    if not allows(db, w, version, profile):
        raise ToolError("dataset_id: you may read this dataset's description, not its data")
    metadata = Metadata.model_validate(version.document)
    source = Source(
        dataset_id=dataset.id,
        version=label(version),
        licence=metadata.licence,
        citation=citation(
            dataset, version, metadata, db.get_one(Organisation, dataset.organisation_id).name
        ),
        url=f"{page_url(dataset)}/versions/{label(version)}",
    )
    return sources(db, version), source


def token_user(request: Request, header: str) -> tuple[UUID, UUID]:
    """The user and token behind a bearer header; raises by_token's HTTPException."""
    with Session(engine()) as db:
        user_id = by_token(request, db, header).user.id
        secret = header.partition(" ")[2]
        token_id = db.scalars(select(ApiToken.id).where(ApiToken.key == keyed(secret))).one()
        db.commit()
        return user_id, token_id
