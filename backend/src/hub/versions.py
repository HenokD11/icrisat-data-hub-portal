"""Versions (plan M5): a published version is frozen and stays readable and citable; a change
is a draft of the next version, reviewed like the first. A version less restricted than the
last released one is published only when a curator approves that (hub.reviews), and any two
versions the caller may see can be compared.
"""

from typing import Annotated, get_args
from uuid import UUID

from fastapi import APIRouter, HTTPException, Path, Query
from pydantic import BaseModel, Field, JsonValue
from sqlalchemy import select
from sqlalchemy.orm import Session

from hub import audit
from hub.authz import LABEL, RELEASED, numbered, who
from hub.datasets import DatasetOut, dataset_out, files_of, label, links_of, shown
from hub.db import DB
from hub.gates import Visible
from hub.metadata import AccessLevel
from hub.models import Dataset, DatasetFile, DatasetLink, DatasetVersion, User
from hub.security import Caller, Viewer

router = APIRouter(prefix="/datasets", tags=["Datasets"])

VersionLabel = Annotated[str, Path(pattern=LABEL)]
LEVELS = get_args(AccessLevel)  # least to most restricted


class Change(BaseModel):
    field: str
    before: JsonValue
    after: JsonValue


class FileChanges(BaseModel):
    added: list[str]
    removed: list[str]
    changed: list[str]  # same name, other bytes


class Diff(BaseModel):
    before: str
    after: str
    metadata: list[Change]
    files: FileChanges
    looser_access: bool


def _level(version: DatasetVersion) -> int:
    return LEVELS.index(version.document.get("access_level") or "restricted")


def looser(db: Session, version: DatasetVersion) -> tuple[str, str] | None:
    """(before, after) access levels when the version is less restricted than the last
    released one, else None."""
    last = db.scalar(
        select(DatasetVersion)
        .where(
            DatasetVersion.dataset_id == version.dataset_id,
            DatasetVersion.status.in_(RELEASED),
            DatasetVersion.id != version.id,
        )
        .order_by(DatasetVersion.major.desc(), DatasetVersion.minor.desc())
        .limit(1)
    )
    if last is None or _level(version) >= _level(last):
        return None
    return LEVELS[_level(last)], LEVELS[_level(version)]


def _version(
    db: Session, dataset_id: UUID, number: str, viewer: User | None
) -> tuple[Dataset, DatasetVersion]:
    found = numbered(db, who(db, viewer), dataset_id, number)
    if found is None:
        raise HTTPException(404, "version_not_found")
    return found


@router.get("/{dataset_id}/versions/{number}")
def get_version(dataset_id: UUID, number: VersionLabel, viewer: Viewer, db: DB) -> DatasetOut:
    """One version, e.g. 1.0: an earlier version stays readable and citable."""
    dataset, version = _version(db, dataset_id, number, viewer)
    return shown(db, who(db, viewer), version, dataset_out(db, dataset, version))


class Between(BaseModel):
    before: str = Field(pattern=LABEL)
    after: str = Field(pattern=LABEL)


@router.get("/{dataset_id}/diff")
def compare_versions(
    dataset_id: UUID, between: Annotated[Between, Query()], viewer: Viewer, db: DB
) -> Diff:
    """What changed between two versions the caller may see: metadata fields, files, and
    whether access became looser."""
    old = _version(db, dataset_id, between.before, viewer)[1]
    new = _version(db, dataset_id, between.after, viewer)[1]
    a, b = old.document, new.document
    fields = sorted(a.keys() | b.keys())
    changes = [
        Change(field=k, before=a.get(k), after=b.get(k)) for k in fields if a.get(k) != b.get(k)
    ]
    was, now = ({f.name: f.sha256 for f in files_of(db, v)} for v in (old, new))
    files = FileChanges(
        added=sorted(now.keys() - was.keys()),
        removed=sorted(was.keys() - now.keys()),
        changed=sorted(n for n in was.keys() & now.keys() if was[n] != now[n]),
    )
    return Diff(
        before=label(old),
        after=label(new),
        metadata=changes,
        files=files,
        looser_access=_level(new) < _level(old),
    )


@router.post("/{dataset_id}/versions", status_code=201)
def create_version(visible: Visible, caller: Caller, db: DB) -> DatasetOut:
    """A draft of the next version, copied from the published one; files are reused as they are.
    It is minor (1.1) until a file changes, then major (2.0)."""
    dataset, current = visible
    if dataset.owner_id != caller.user.id:
        raise HTTPException(403, "owner_only")
    if current.status != "published":
        raise HTTPException(409, "not_published")
    draft = DatasetVersion(
        dataset_id=dataset.id,
        major=current.major,
        minor=current.minor + 1,
        status="draft",
        document=current.document,
    )
    db.add(draft)
    db.flush()
    for link in links_of(db, current):
        db.add(
            DatasetLink(
                version_id=draft.id,
                name=link.name,
                kind=link.kind,
                url=link.url,
                secret_env=link.secret_env,
                status=link.status,
                checked_at=link.checked_at,
            )
        )
    for f in files_of(db, current):
        db.add(
            DatasetFile(
                version_id=draft.id, name=f.name, sha256=f.sha256, size=f.size, tables=f.tables
            )
        )
    db.flush()
    audit.record(
        db, dataset.owner_id, audit.VersionStarted(dataset_id=dataset.id, version=label(draft))
    )
    return dataset_out(db, dataset, draft)


def file_changed(version: DatasetVersion) -> None:
    """A file change makes the draft the next major version (1.1 becomes 2.0)."""
    if version.minor:
        version.major, version.minor = version.major + 1, 0
