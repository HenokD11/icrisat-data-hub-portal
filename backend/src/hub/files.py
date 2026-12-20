"""Files in a dataset draft. The request body streams to FILES_DIR and is stored once, under its
SHA-256, so the stored name never comes from the user and identical files share one copy.

ponytail: one request per file through the API, no resume. Browser-to-S3 multipart uploads
(plan M4) replace `_store` once the storage service is chosen (M12). Bytes no file refers to
any more are removed by hub.sweep.
"""

import hashlib
import re
from pathlib import Path
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi import Path as PathParam
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from hub import audit
from hub.agents import usage
from hub.authz import who
from hub.datasets import DatasetOut, dataset_out, label
from hub.db import DB, get_or_404
from hub.describe import TableOut, TableSchema, describe
from hub.duplicates import Copies, copies, refuse_twice
from hub.gates import OwnDraft, Profiled, Reader, still_editable, within_quota
from hub.models import Dataset, DatasetFile, DatasetVersion, User
from hub.parquet import copies_of, fingerprinted, kind_of, stored, table_copies, tables_of
from hub.query import QueryOut, head
from hub.scan import scan
from hub.settings import settings
from hub.terminag import terms_in
from hub.versions import file_changed

router = APIRouter(prefix="/datasets", tags=["Datasets"])

MAX_BYTES = 200 * 1024 * 1024
PARQUET = "application/vnd.apache.parquet"
FILES_PER_VERSION = 50
PREVIEW = 20  # rows
SIGNATURES = {  # what each type's bytes must start with; a CSV must also hold no NUL byte
    "csv": b"",
    "xlsx": b"PK\x03\x04",
    "docx": b"PK\x03\x04",
    "xls": b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",
}
FileName = Annotated[
    str, PathParam(max_length=255, pattern=r"(?i)^[\w\- .()]+\.(csv|xlsx|xls|docx)$")
]


async def _receive(request: Request, temporary: Path) -> tuple[str, int, bytes, bool]:
    """Write the body to `temporary`: its SHA-256, size, first bytes and whether it holds NUL."""
    digest, size, head, nul = hashlib.sha256(), 0, b"", False
    with temporary.open("wb") as out:
        async for chunk in request.stream():
            size, head, nul = size + len(chunk), (head + chunk)[:8], nul or b"\x00" in chunk
            if size > MAX_BYTES:
                raise HTTPException(413, "file_too_large")
            digest.update(chunk)
            out.write(chunk)
    return digest.hexdigest(), size, head, nul


def _check(kind: str, size: int, head: bytes, *, nul: bool) -> None:
    if size == 0:
        raise HTTPException(400, "empty_file")
    if (kind == "csv" and nul) or not head.startswith(SIGNATURES[kind]):
        raise HTTPException(415, "file_type_mismatch")


async def _store(request: Request, name: str) -> tuple[str, int, list[TableOut]]:
    kind = kind_of(name)
    root = settings().files_dir
    root.mkdir(parents=True, exist_ok=True)
    temporary = root / f"{uuid4().hex}.part"
    try:
        sha256, size, head, nul = await _receive(request, temporary)
        _check(kind, size, head, nul=nul)
        await run_in_threadpool(scan, temporary)
        tables = await run_in_threadpool(describe, temporary, kind, settings().terminag_dir)
        if kind == "csv":  # its one table is named after the file, not the temporary copy
            tables[0].name = Path(name).stem
        target = stored(sha256)
        target.parent.mkdir(exist_ok=True)
        temporary.replace(target)
        paths = await run_in_threadpool(table_copies, target, kind, tables)
        tables = await run_in_threadpool(fingerprinted, paths, tables)
    finally:
        temporary.unlink(missing_ok=True)
    return sha256, size, tables


def _add(db: Session, dataset: Dataset, version: DatasetVersion, file: DatasetFile) -> None:
    file.version_id = version.id
    db.merge(file)
    file_changed(version)
    db.flush()
    event = audit.FileAdded(
        dataset_id=dataset.id, name=file.name, sha256=file.sha256, size=file.size
    )
    audit.record(db, dataset.owner_id, event)


class Uploaded(DatasetOut):
    copies: Copies  # other datasets already holding these bytes


@router.put("/{dataset_id}/draft/files/{name}")
async def upload_file(name: FileName, request: Request, draft: OwnDraft, db: DB) -> Uploaded:
    """Add or replace one file of the draft; the request body is the file's bytes. The same
    bytes under another name in the draft are refused (409 duplicate_file).

    The transaction ends before the body is read, so a slow upload holds no connection.
    ponytail: the database calls here run on the event loop (a few ms each); move them to a
    thread if uploads ever queue behind them.
    """
    dataset, version = draft
    owner = db.get_one(User, dataset.owner_id)
    within_quota(db, owner, 0)  # already over: the body is never read
    db.commit()
    sha256, size, tables = await _store(request, name)
    still_editable(db, version)  # locks the version, so concurrent uploads count one at a time
    within_quota(db, owner, size)  # again with this file, in turn with the owner's other uploads
    others = select(func.count()).where(
        DatasetFile.version_id == version.id, DatasetFile.name != name
    )
    if (db.scalar(others) or 0) >= FILES_PER_VERSION:
        raise HTTPException(409, "too_many_files")
    refuse_twice(db, version, name, sha256)
    profile = [t.model_dump(mode="json") for t in tables]
    new = DatasetFile(name=name, sha256=sha256, size=size, tables=profile)
    same = db.get(DatasetFile, (version.id, name))
    if same is None or same.sha256 != sha256:  # the same bytes again change nothing
        _add(db, dataset, version, new)
    found = await run_in_threadpool(copies, db, who(db, owner), dataset, new)
    return Uploaded(**dataset_out(db, dataset, version).model_dump(), copies=found)


class FileDetail(BaseModel):
    name: str
    size: int
    sha256: str
    tables: list[TableOut]
    copies: Copies  # other datasets holding the same bytes, for curators reviewing it


def _own_file(
    name: FileName, draft: OwnDraft, db: DB
) -> tuple[Dataset, DatasetVersion, DatasetFile]:
    return *draft, get_or_404(db, DatasetFile, (draft[1].id, name), "file_not_found")


OwnFile = Annotated[tuple[Dataset, DatasetVersion, DatasetFile], Depends(_own_file)]


@router.delete("/{dataset_id}/draft/files/{name}", status_code=204)
def remove_file(own: OwnFile, db: DB) -> None:
    """Remove a file from the caller's draft."""
    dataset, version, file = own
    db.delete(file)
    file_changed(version)
    audit.record(db, dataset.owner_id, audit.FileRemoved(dataset_id=dataset.id, name=file.name))


@router.get("/{dataset_id}/files/{name}")
def get_file(name: FileName, profiled: Profiled, db: DB) -> FileDetail:
    """The file's tables: each with its column profile and its data dictionary."""
    dataset, version, viewer = profiled
    file = get_or_404(db, DatasetFile, (version.id, name), "file_not_found")
    found = copies(db, who(db, viewer), dataset, file)
    return FileDetail(
        name=file.name, size=file.size, sha256=file.sha256, tables=tables_of(file), copies=found
    )


def _known(schema: TableSchema) -> bool:
    """Every standard name is a terminag variable, where this server has terminag."""
    folder = settings().terminag_dir
    names = {f.standard_name for f in schema.fields} - {None}
    return folder is None or names <= terms_in(folder).keys()


@router.put("/{dataset_id}/draft/files/{name}/tables/{index}/schema")
def edit_dictionary(index: int, body: TableSchema, own: OwnFile, db: DB) -> TableSchema:
    """The owner edits titles, descriptions, units and terms; names and types come from the data."""
    dataset, _, file = own
    if not 0 <= index < len(file.tables):
        raise HTTPException(404, "table_not_found")
    table = TableOut.model_validate(file.tables[index])
    if [(f.name, f.type) for f in body.fields] != [
        (f.name, f.type) for f in table.table_schema.fields
    ]:
        raise HTTPException(422, "fields_must_match_columns")
    if not _known(body):
        raise HTTPException(422, "unknown_standard_name")  # GET /vocab/terminag lists them
    table.table_schema = body
    file.tables = [*file.tables[:index], table.model_dump(mode="json"), *file.tables[index + 1 :]]
    event = audit.DictionaryEdited(dataset_id=dataset.id, file=file.name, table=index)
    audit.record(db, dataset.owner_id, event)
    return body


@router.get("/{dataset_id}/files/{name}/content")
def download_file(name: FileName, request: Request, reader: Reader, db: DB) -> FileResponse:
    """The file's bytes, with the licence linked (and AI-use signals on open data). Range
    requests let DuckDB or pandas read it remotely. One download is one event: only a single
    range that starts past the first byte, with no If-Range (which can turn it into the whole
    file), goes unlogged."""
    dataset, version, user = reader
    file = get_or_404(db, DatasetFile, (version.id, name), "file_not_found")
    part = re.fullmatch(r"bytes=[1-9]\d*-\d*", request.headers.get("range", ""), re.IGNORECASE)
    if part is None or "if-range" in request.headers:
        event = audit.FileDownloaded(dataset_id=dataset.id, version=label(version), name=name)
        audit.record(db, user.id if user else None, event)
    return FileResponse(stored(file.sha256), filename=file.name, headers=usage(db, version))


@router.get("/{dataset_id}/files/{name}/tables/{index}/preview")
def get_table_preview(name: FileName, index: int, profiled: Profiled, db: DB) -> QueryOut:
    """The table's first 20 rows, typed, to show what its values look like."""
    file = get_or_404(db, DatasetFile, (profiled[1].id, name), "file_not_found")
    if not 0 <= index < len(file.tables):
        raise HTTPException(404, "table_not_found")
    made = (stored(file.sha256), kind_of(file.name), tables_of(file))
    db.commit()  # making a missing copy and reading it take seconds: hold no connection meanwhile
    return head(table_copies(*made)[index], PREVIEW)


@router.get("/{dataset_id}/files/{name}/tables/{index}/parquet")
def download_table(name: FileName, index: int, reader: Reader, db: DB) -> FileResponse:
    """One table as typed Parquet, an open format any data tool reads; logged as a download."""
    dataset, version, user = reader
    file = get_or_404(db, DatasetFile, (version.id, name), "file_not_found")
    if not 0 <= index < len(file.tables):
        raise HTTPException(404, "table_not_found")
    event = audit.FileDownloaded(
        dataset_id=dataset.id, version=label(version), name=f"{name} table {index}.parquet"
    )
    audit.record(db, user.id if user else None, event)
    filename = f"{Path(name).stem}.{index}.parquet"
    return FileResponse(
        copies_of(file)[index], filename=filename, media_type=PARQUET, headers=usage(db, version)
    )
