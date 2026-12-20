"""Duplicate files, spotted by SHA-256 so a renamed copy is caught too. The same bytes twice in
one draft are refused (DuplicateFileError); the same bytes, or the same table in any format (its
fingerprint), in another dataset are only reported, as a shared lookup table or a re-release can
be right. A report names only the datasets the caller may see, and says whether there are
others, so a restricted dataset is never revealed.
"""

from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from hub.authz import Who, record
from hub.models import Dataset, DatasetFile, DatasetVersion


class DuplicateFileError(Exception):
    def __init__(self, same_as: str) -> None:
        super().__init__(same_as)
        self.same_as = same_as


class Copy(BaseModel):
    dataset_id: UUID
    title: str | None


class Copies(BaseModel):
    """Other datasets holding the same bytes or the same table: those the caller may see, and
    whether there are more the caller may not."""

    datasets: list[Copy]
    elsewhere: bool


def refuse_twice(db: Session, version: DatasetVersion, name: str, sha256: str) -> None:
    """Refuse bytes already in this version under another name."""
    same = select(DatasetFile.name).where(
        DatasetFile.version_id == version.id, DatasetFile.sha256 == sha256, DatasetFile.name != name
    )
    if existing := db.scalar(same.limit(1)):
        raise DuplicateFileError(existing)


def copies(db: Session, w: Who, dataset: Dataset, file: DatasetFile) -> Copies:
    """Every other dataset with a version holding the file's bytes, or one of its tables in any
    format (hub.parquet.fingerprinted)."""
    marks = [t["fingerprint"] for t in file.tables if t.get("fingerprint")]
    same = [DatasetFile.tables.contains([{"fingerprint": m}]) for m in marks]
    query = (
        select(Dataset.id, DatasetVersion.document["title"].astext, record(w))
        .join(DatasetVersion)
        .join(DatasetFile, DatasetFile.version_id == DatasetVersion.id)
        .where(or_(DatasetFile.sha256 == file.sha256, *same), Dataset.id != dataset.id)
        .order_by(Dataset.created_at, DatasetVersion.major, DatasetVersion.minor)
    )
    seen: dict[UUID, str | None] = {}
    others: set[UUID] = set()
    for dataset_id, title, visible in db.execute(query):
        if visible:
            seen[dataset_id] = title  # the latest version the caller may see names it
        others.add(dataset_id)
    found = [Copy(dataset_id=i, title=t) for i, t in seen.items()]
    return Copies(datasets=found, elsewhere=bool(others - seen.keys()))
