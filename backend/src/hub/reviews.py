"""Review workflow (plan M3): the owner submits; a reviewer (Admin, or a Curator of the
dataset's category) returns with a reason, publishes or withdraws. Each dataset has one
thread between its owner and its reviewers.

ponytail: emails are logged on `hub.mail` until an email service is chosen.
"""

import logging
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from hub import audit
from hub.authz import reviewer, who
from hub.datasets import DatasetOut, dataset_out, dataset_outs, label, reviews
from hub.db import DB
from hub.gates import Visible, party
from hub.metadata import Metadata
from hub.models import (
    CuratorCategory,
    Dataset,
    DatasetVersion,
    ReviewMessage,
    User,
    VersionStatus,
)
from hub.security import Caller, Text, now
from hub.versions import looser

router = APIRouter(tags=["Reviews"])
mail = logging.getLogger("hub.mail")


class Submit(BaseModel):
    action: Literal["submit"]


class Publish(BaseModel):
    action: Literal["publish"]
    approve_looser_access: bool = False  # needed when less restricted than the last release


class Return(BaseModel):
    action: Literal["return"]
    reason: Text


class Withdraw(BaseModel):
    action: Literal["withdraw"]
    reason: Text


Move = Annotated[Submit | Publish | Return | Withdraw, Field(discriminator="action")]

# The only place statuses change: action -> (statuses it applies to, status it leads to).
MOVES: dict[str, tuple[tuple[VersionStatus, ...], VersionStatus]] = {
    "submit": (("draft", "returned"), "submitted"),
    "return": (("submitted",), "returned"),
    "publish": (("submitted",), "published"),
    "withdraw": (("published",), "withdrawn"),
}


class MessageIn(BaseModel):
    body: Text


class MessageOut(BaseModel):
    id: UUID
    author_id: UUID
    author_name: str
    at: datetime
    body: str


def _authorise(
    db: Session, user: User, visible: tuple[Dataset, DatasetVersion], move: Move
) -> None:
    dataset, version = visible
    if not isinstance(move, Submit):
        if not reviews(db, user, version):
            raise HTTPException(403, "reviewer_only")
    elif dataset.owner_id != user.id:
        raise HTTPException(403, "owner_only")
    elif dataset_out(db, dataset, version).missing:
        raise HTTPException(409, "incomplete")  # GET the dataset for the missing fields


def _say(db: Session, author: User, dataset: Dataset, body: str) -> ReviewMessage:
    message = ReviewMessage(dataset_id=dataset.id, author_id=author.id, body=body)
    db.add(message)
    db.flush()
    db.refresh(message)
    audit.record(db, author.id, audit.MessagePosted(dataset_id=dataset.id, message_id=message.id))
    return message


def _notify(db: Session, dataset: Dataset, version: DatasetVersion) -> None:
    """Submitted: the category's curators. Anything else: the owner."""
    metadata = Metadata.model_validate(version.document)
    query = select(User.email).where(User.id == dataset.owner_id)
    if version.status == "submitted":
        curators = CuratorCategory.category_id == metadata.category_id
        query = select(User.email).join(CuratorCategory).where(curators)
    title = metadata.title
    for email in db.scalars(query):
        mail.info("to=%s subject=%s: %r", email, version.status.capitalize(), title)


def _loosening(db: Session, user: User, version: DatasetVersion, move: Move) -> None:
    """A version less restricted than the last release is published only with approval."""
    if not isinstance(move, Publish) or (change := looser(db, version)) is None:
        return
    if not move.approve_looser_access:
        raise HTTPException(409, "looser_access")  # GET .../diff shows the change
    before, after = change
    event = audit.AccessLoosened(
        dataset_id=version.dataset_id, version=label(version), before=before, after=after
    )
    audit.record(db, user.id, event)


def _targets(
    db: Session, visible: tuple[Dataset, DatasetVersion], move: Move
) -> list[DatasetVersion]:
    """The versions a move changes, locked and re-read first, so of two reviewers acting at
    once the second sees the first one's result. Withdrawing takes down every published
    version, so an earlier one cannot stand in for it, whatever state a newer draft is in."""
    dataset, version = visible
    applies_to, _ = MOVES[move.action]
    locked = (
        select(DatasetVersion)
        .where(DatasetVersion.dataset_id == dataset.id)
        .order_by(DatasetVersion.major.desc(), DatasetVersion.minor.desc())
        .with_for_update()
        .execution_options(populate_existing=True)  # `version` is refreshed too
    )
    every = db.scalars(locked).all()
    if isinstance(move, Withdraw):
        found = [v for v in every if v.status in applies_to]
    else:
        found = [version] if version.status in applies_to else []
    if not found:
        raise HTTPException(409, "invalid_transition")
    return found


@router.post("/datasets/{dataset_id}/status")
def change_status(body: Move, visible: Visible, caller: Caller, db: DB) -> DatasetOut:
    """Move a version through review: submit, return (with a reason), publish or withdraw."""
    dataset, version = visible
    targets = _targets(db, visible, body)
    _authorise(db, caller.user, (dataset, targets[0]), body)
    _loosening(db, caller.user, version, body)
    reason = body.reason if isinstance(body, Return | Withdraw) else None
    for target in targets:
        before, target.status = target.status, MOVES[body.action][1]
        target.status_at, target.status_reason = now(), reason
        event = audit.StatusChanged(
            dataset_id=dataset.id,
            version=label(target),
            before=before,
            after=target.status,
            reason=reason,
        )
        audit.record(db, caller.user.id, event)
    if reason:
        _say(db, caller.user, dataset, reason)
    _notify(db, dataset, targets[0])
    return dataset_out(db, dataset, version)


@router.get("/datasets/{dataset_id}/messages")
def list_messages(visible: Visible, caller: Caller, db: DB) -> list[MessageOut]:
    """The review thread of a dataset; its owner and reviewers only."""
    dataset = party(db, caller.user, visible)
    query = select(ReviewMessage, User.name).join(User, User.id == ReviewMessage.author_id)
    query = query.where(ReviewMessage.dataset_id == dataset.id)
    return [
        MessageOut(id=m.id, author_id=m.author_id, author_name=name, at=m.at, body=m.body)
        for m, name in db.execute(query.order_by(ReviewMessage.at, ReviewMessage.id))
    ]


@router.post("/datasets/{dataset_id}/messages", status_code=201)
def post_message(body: MessageIn, visible: Visible, caller: Caller, db: DB) -> MessageOut:
    """Add a message to the review thread; its owner and reviewers only."""
    m = _say(db, caller.user, party(db, caller.user, visible), body.body)
    return MessageOut(
        id=m.id, author_id=m.author_id, author_name=caller.user.name, at=m.at, body=m.body
    )


@router.get("/review-queue")
def list_review_queue(caller: Caller, db: DB) -> list[DatasetOut]:
    """Submitted datasets the caller reviews, longest waiting first."""
    query = (
        select(Dataset, DatasetVersion)
        .join(DatasetVersion)
        .where(DatasetVersion.status == "submitted", reviewer(who(db, caller.user)))
        .order_by(DatasetVersion.status_at)
    )
    return dataset_outs(db, [(d, v) for d, v in db.execute(query)])
