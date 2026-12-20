"""How routes find the version a caller reads or edits. A draft is its owner's alone; reviewers
see it from submission, everyone signed in once it is published."""

from collections.abc import Callable
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from hub import audit
from hub.authz import LABEL, Rule, data, newest, numbered, profile, reads, who
from hub.datasets import reviews
from hub.db import DB
from hub.models import Dataset, DatasetVersion, User, VersionStatus
from hub.security import Caller, Viewer

EDITABLE: tuple[VersionStatus, ...] = ("draft", "returned")


def _chosen(
    dataset_id: UUID,
    viewer: Viewer,
    db: DB,
    version: Annotated[str | None, Query(pattern=LABEL, description="e.g. 1.0")] = None,
) -> tuple[Dataset, DatasetVersion]:
    """The newest version the caller sees (hub.authz.newest), or the one named by ?version=;
    with none, 404 so hidden datasets stay hidden."""
    w = who(db, viewer)
    found = numbered(db, w, dataset_id, version) if version else newest(db, w, dataset_id)
    if found is None:
        raise HTTPException(404, "dataset_not_found")
    return found


def _visible(dataset_id: UUID, viewer: Viewer, db: DB) -> tuple[Dataset, DatasetVersion]:
    return _chosen(dataset_id, viewer, db)


Visible = Annotated[tuple[Dataset, DatasetVersion], Depends(_visible)]
Seen = tuple[Dataset, DatasetVersion, User | None]  # the visible version and the caller


def _gate(rule: Rule) -> Callable[..., Seen]:
    """Any version the caller sees, by ?version=; files of a withdrawn one are 403."""

    def allowed(
        visible: Annotated[tuple[Dataset, DatasetVersion], Depends(_chosen)], viewer: Viewer, db: DB
    ) -> Seen:
        if visible[1].id not in reads(db, who(db, viewer), [visible[1]], rule):
            raise HTTPException(403, "no_data_access")
        return *visible, viewer

    return allowed


Reader = Annotated[Seen, Depends(_gate(data))]  # files, table copies and link addresses
Profiled = Annotated[Seen, Depends(_gate(profile))]  # column names, profiles, quality report


def party(db: Session, user: User, visible: tuple[Dataset, DatasetVersion]) -> Dataset:
    """The owner and the dataset's reviewers; readers of a published dataset are not."""
    dataset, version = visible
    if dataset.owner_id != user.id and not reviews(db, user, version):
        raise HTTPException(403, "owner_or_reviewer_only")
    return dataset


def _own_draft(visible: Visible, caller: Caller) -> tuple[Dataset, DatasetVersion]:
    """The owner's editable version: draft, or returned by a reviewer."""
    dataset, version = visible
    if dataset.owner_id != caller.user.id:
        raise HTTPException(403, "owner_only")
    if version.status not in EDITABLE:
        raise HTTPException(409, "not_editable")
    return visible


UPLOAD_BYTES_PER_DAY = 10 * 1024**3  # per user, admins aside


def within_quota(db: Session, owner: User, incoming: int) -> None:
    """Refuse an upload that takes the owner past the day's bytes. Their uploads take turns from
    here to the end of the transaction, so two at once cannot both slip under."""
    db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"upload:{owner.id}"))))
    used = audit.today(db, owner.id, audit.FileAdded, "size")
    if owner.role != "admin" and used + incoming > UPLOAD_BYTES_PER_DAY:  # admins: anything already
        raise HTTPException(429, "upload_quota")


def still_editable(db: Session, version: DatasetVersion) -> None:
    """After slow work outside a transaction (an upload, a link check), lock the version and
    check again: it may have been submitted meanwhile."""
    db.refresh(version, with_for_update=True)
    if version.status not in EDITABLE:
        raise HTTPException(409, "not_editable")


# The caller is the owner, so routes using it audit with dataset.owner_id as the actor.
OwnDraft = Annotated[tuple[Dataset, DatasetVersion], Depends(_own_draft)]
