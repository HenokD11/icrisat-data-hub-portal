"""The dataset record, built for one version or many in a fixed number of queries. How routes
find the version a caller reads or edits is in hub.gates."""

from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator
from sqlalchemy import select
from sqlalchemy.orm import Session

from hub.authz import (
    ANONYMOUS,
    RELEASED,
    Who,
    allows,
    data,
    profile,
    reads,
    reviewer,
    who,
)
from hub.metadata import Metadata, missing
from hub.models import (
    Dataset,
    DatasetFile,
    DatasetLink,
    DatasetVersion,
    Organisation,
    User,
    VersionStatus,
)
from hub.settings import settings

Pair = tuple[Dataset, DatasetVersion]


class FileOut(BaseModel):
    name: str
    size: int
    sha256: str | None  # None without download access


class LinkSummary(BaseModel):
    """What the record shows of a pointer; its address and the check's reason need data access."""

    name: str
    kind: str
    # The verdict without its reason, which can name the host: "broken: HTTP 404" -> "broken".
    status: Annotated[
        Literal["ok", "broken", "refused", "not checked"],
        BeforeValidator(lambda s: str(s).split(":")[0]),
    ]


class DatasetOut(BaseModel):
    id: UUID
    owner_id: UUID | None  # None without an account, like the owner's name and the contact
    owner_name: str | None
    organisation_id: UUID
    version: str
    status: VersionStatus
    status_at: datetime | None  # when review last moved this version: submitted, published...
    status_reason: str | None  # the reviewer's reason, for a return or withdrawal
    created_at: datetime  # the dataset
    updated_at: datetime  # this version
    metadata: Metadata
    missing: list[str]  # required fields still empty; submission needs []
    files: list[FileOut]
    links: list[LinkSummary]
    citation: str
    released: list[str]  # published and withdrawn versions, newest first
    embargo_until: date | None
    embargo_reason: str | None  # an embargo is in force while this is set
    # What the caller may do with the data; True on the owner's and reviewers' routes
    can_download: bool = True  # files, Parquet copies, link addresses
    can_see_columns: bool = True  # column names, profiles, previews, quality report


def label(version: DatasetVersion) -> str:
    return f"{version.major}.{version.minor}"


def versions(db: Session, dataset: Dataset) -> list[DatasetVersion]:
    """Newest first."""
    query = select(DatasetVersion).where(DatasetVersion.dataset_id == dataset.id)
    return list(
        db.scalars(query.order_by(DatasetVersion.major.desc(), DatasetVersion.minor.desc()))
    )


def page_url(dataset: Dataset) -> str:
    return f"{settings().public_url}/datasets/{dataset.id}"


def files_of(db: Session, version: DatasetVersion) -> list[DatasetFile]:
    query = select(DatasetFile).where(DatasetFile.version_id == version.id)
    return list(db.scalars(query.order_by(DatasetFile.name)))


def links_of(db: Session, version: DatasetVersion) -> list[DatasetLink]:
    query = select(DatasetLink).where(DatasetLink.version_id == version.id)
    return list(db.scalars(query.order_by(DatasetLink.name)))


def grouped[T](rows: Iterable[T], key: Callable[[T], UUID]) -> dict[UUID, list[T]]:
    """Rows by key, in their order."""
    out: dict[UUID, list[T]] = defaultdict(list)
    for row in rows:
        out[key(row)].append(row)
    return out


def files_by_version(db: Session, ids: Iterable[UUID]) -> dict[UUID, list[DatasetFile]]:
    query = select(DatasetFile).where(DatasetFile.version_id.in_(ids)).order_by(DatasetFile.name)
    return grouped(db.scalars(query), lambda f: f.version_id)


def citation(dataset: Dataset, version: DatasetVersion, metadata: Metadata, publisher: str) -> str:
    """DataCite's order: Creators (Year). Title. Version. Publisher. Identifier. The publisher
    is the dataset's organisation."""
    authors = "; ".join(a.name for a in metadata.authors) or "Anonymous"
    year = metadata.issue_date.year if metadata.issue_date else "n.d."
    address = f"{page_url(dataset)}/versions/{label(version)}"
    title = metadata.title or "Untitled"
    return f"{authors} ({year}). {title}. Version {label(version)}. {publisher}. {address}"


@dataclass(frozen=True)
class _Loaded:
    """What records of many versions need, read in one query each (see _load)."""

    names: dict[UUID, str]  # of owners and organisations, by id
    versions: dict[UUID, list[DatasetVersion]]  # by dataset, newest first
    files: dict[UUID, list[DatasetFile]]  # by version
    links: dict[UUID, list[DatasetLink]]  # by version


def _load(db: Session, pairs: Sequence[Pair]) -> _Loaded:
    owners, orgs = {d.owner_id for d, _ in pairs}, {d.organisation_id for d, _ in pairs}
    people = db.execute(select(User.id, User.name).where(User.id.in_(owners)))
    places = db.execute(select(Organisation.id, Organisation.name).where(Organisation.id.in_(orgs)))
    names: dict[UUID, str] = dict((*people, *places))
    every = select(DatasetVersion).where(DatasetVersion.dataset_id.in_({d.id for d, _ in pairs}))
    newest_first = every.order_by(DatasetVersion.major.desc(), DatasetVersion.minor.desc())
    links = select(DatasetLink).where(DatasetLink.version_id.in_([v.id for _, v in pairs]))
    return _Loaded(
        names=names,
        versions=grouped(db.scalars(newest_first), lambda v: v.dataset_id),
        files=files_by_version(db, [v.id for _, v in pairs]),
        links=grouped(db.scalars(links.order_by(DatasetLink.name)), lambda x: x.version_id),
    )


def _out(dataset: Dataset, version: DatasetVersion, loaded: _Loaded) -> DatasetOut:
    metadata = Metadata.model_validate(version.document)
    files = [FileOut(name=f.name, size=f.size, sha256=f.sha256) for f in loaded.files[version.id]]
    links = [LinkSummary.model_validate(x, from_attributes=True) for x in loaded.links[version.id]]
    return DatasetOut(
        id=dataset.id,
        owner_id=dataset.owner_id,
        owner_name=loaded.names[dataset.owner_id],
        organisation_id=dataset.organisation_id,
        version=label(version),
        status=version.status,
        status_at=version.status_at,
        status_reason=version.status_reason,
        created_at=dataset.created_at,
        updated_at=version.updated_at,
        metadata=metadata,
        missing=missing(metadata) + ([] if files or links else ["files"]),
        files=files,
        links=links,
        citation=citation(dataset, version, metadata, loaded.names[dataset.organisation_id]),
        released=[label(v) for v in loaded.versions[dataset.id] if v.status in RELEASED],
        embargo_until=dataset.embargo_until,
        embargo_reason=dataset.embargo_reason,
    )


def dataset_outs(db: Session, pairs: Sequence[Pair]) -> list[DatasetOut]:
    """Records of many versions in a fixed number of queries, however many there are."""
    if not pairs:
        return []
    loaded = _load(db, pairs)
    return [_out(d, v, loaded) for d, v in pairs]


def dataset_out(db: Session, dataset: Dataset, version: DatasetVersion) -> DatasetOut:
    return dataset_outs(db, [(dataset, version)])[0]


def shown(db: Session, w: Who, version: DatasetVersion, out: DatasetOut) -> DatasetOut:
    return _shown(db, w, [version], [out])[0]


def records(db: Session, w: Who, version_ids: Sequence[UUID]) -> list[DatasetOut]:
    """These versions' records as this caller sees them, in their order, in a fixed number of
    queries."""
    query = select(Dataset, DatasetVersion).join(DatasetVersion)
    found = {v.id: (d, v) for d, v in db.execute(query.where(DatasetVersion.id.in_(version_ids)))}
    pairs = [found[i] for i in version_ids]
    return _shown(db, w, [v for _, v in pairs], dataset_outs(db, pairs))


def _shown(
    db: Session, w: Who, versions: Sequence[DatasetVersion], outs: Sequence[DatasetOut]
) -> list[DatasetOut]:
    """Records as this caller sees them. Contact details and the owner's name are for people
    with an account, so no one collects them in bulk."""
    download, columns = reads(db, w, versions, data), reads(db, w, versions, profile)
    seen: list[DatasetOut] = []
    for version, out in zip(versions, outs, strict=True):
        can: dict[str, object] = {
            "can_download": version.id in download,
            "can_see_columns": version.id in columns,
        }
        if version.id not in download:  # a hash would let anyone confirm a copy of the file
            can["files"] = [f.model_copy(update={"sha256": None}) for f in out.files]
        if w == ANONYMOUS:
            metadata = out.metadata.model_copy(update={"contact": None})
            can |= {"metadata": metadata, "owner_id": None, "owner_name": None}
        seen.append(out.model_copy(update=can))
    return seen


def reviews(db: Session, user: User, version: DatasetVersion) -> bool:
    return allows(db, who(db, user), version, reviewer)
