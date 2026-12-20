"""Grants, access requests and embargo (plan M2). Stewards are the owner and the dataset's
reviewers; nothing is granted automatically.

ponytail: no Five Safes checklist on a decision yet; add it when curators ask for one.
"""

import logging
from datetime import UTC, date, datetime, time
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from hub import audit
from hub.authz import allows, data, who
from hub.db import DB
from hub.gates import Visible, party
from hub.models import AccessRequest, AccessRequestStatus, Dataset, Grant, OrganisationDomain, User
from hub.organisations import Domain
from hub.security import Caller, Email, Text

router = APIRouter(prefix="/datasets", tags=["Access"])
mail = logging.getLogger("hub.mail")


def _future(day: date) -> date:
    if day <= datetime.now(UTC).date():
        raise ValueError("must be in the future")
    return day


Expiry = Annotated[date, AfterValidator(_future)]


class Agreement(BaseModel):
    """The data use agreement a requester accepts; kept in the audit log."""

    purpose: Text
    no_reidentification: Literal[True]
    no_passing_on: Literal[True]


class Approve(BaseModel):
    decision: Literal["approve"]
    expires: Expiry


class Refuse(BaseModel):
    decision: Literal["refuse"]
    reason: Text | None = None


Decision = Annotated[Approve | Refuse, Field(discriminator="decision")]


class ToPerson(BaseModel):
    kind: Literal["person"]
    email: Email
    expires: Expiry


class ToDomain(BaseModel):
    kind: Literal["domain"]
    domain: Domain
    expires: Expiry


NewGrant = Annotated[ToPerson | ToDomain, Field(discriminator="kind")]


class GrantOut(BaseModel):
    id: UUID
    user_id: UUID | None
    user_name: str | None = None  # the person's; None for a domain grant
    user_email: str | None = None
    domain: str | None
    expires_at: datetime


class RequestOut(BaseModel):
    id: UUID
    user_id: UUID
    user_name: str | None = None  # the requester's, for the owner and reviewers to judge by
    user_email: str | None = None
    purpose: str
    status: AccessRequestStatus
    created_at: datetime


def _named[T: BaseModel](out: type[T], row: object, user: User | None) -> T:
    """`row` as `out`, with the person's name and email."""
    person = {"user_name": user and user.name, "user_email": user and user.email}
    return out.model_validate(row, from_attributes=True).model_copy(update=person)


class Embargo(BaseModel):
    until: Expiry
    reason: Text


def _steward(visible: Visible, caller: Caller, db: DB) -> tuple[Dataset, User]:
    return party(db, caller.user, visible), caller.user


Steward = Annotated[tuple[Dataset, User], Depends(_steward)]


def _end_of(day: date) -> datetime:
    return datetime.combine(day, time.max, UTC)


def _grant(db: Session, grant: Grant, actor: User) -> GrantOut:
    db.add(grant)
    db.flush()
    grantee = str(grant.user_id or grant.domain)
    audit.record(
        db,
        actor.id,
        audit.AccessGranted(dataset_id=grant.dataset_id, grant_id=grant.id, grantee=grantee),
    )
    return _named(GrantOut, grant, db.get(User, grant.user_id) if grant.user_id else None)


@router.post("/{dataset_id}/access-requests", status_code=201)
def request_access(body: Agreement, visible: Visible, caller: Caller, db: DB) -> RequestOut:
    """Anyone who sees the record may ask, during an embargo too."""
    dataset, version = visible
    if allows(db, who(db, caller.user), version, data):
        raise HTTPException(409, "already_has_access")
    pending = select(AccessRequest.id).where(
        AccessRequest.dataset_id == dataset.id,
        AccessRequest.user_id == caller.user.id,
        AccessRequest.status == "pending",
    )
    if db.scalar(pending):
        raise HTTPException(409, "request_pending")
    request = AccessRequest(
        dataset_id=dataset.id, user_id=caller.user.id, purpose=body.purpose, status="pending"
    )
    db.add(request)
    db.flush()
    db.refresh(request)
    audit.record(
        db,
        caller.user.id,
        audit.AccessRequested(dataset_id=dataset.id, request_id=request.id, **body.model_dump()),
    )
    owner = db.get(User, dataset.owner_id)
    mail.info(
        "to=%s subject=Access request from %s", owner.email if owner else "-", caller.user.email
    )
    return _named(RequestOut, request, caller.user)


@router.get("/{dataset_id}/access-requests")
def list_access_requests(steward: Steward, db: DB) -> list[RequestOut]:
    """Requests for access to this dataset; its owner and reviewers only."""
    dataset = steward[0]
    query = (
        select(AccessRequest, User)
        .join(User, User.id == AccessRequest.user_id)
        .where(AccessRequest.dataset_id == dataset.id)
        .order_by(AccessRequest.created_at)
    )
    return [_named(RequestOut, r, u) for r, u in db.execute(query)]


@router.post("/{dataset_id}/access-requests/{request_id}/decision")
def decide_access_request(request_id: UUID, body: Decision, steward: Steward, db: DB) -> RequestOut:
    """Approve (with an expiry) or refuse a pending access request."""
    dataset, actor = steward
    request = db.get(AccessRequest, request_id)
    if request is None or request.dataset_id != dataset.id or request.status != "pending":
        raise HTTPException(404, "request_not_found")
    requester = db.get(User, request.user_id)
    if isinstance(body, Approve):
        request.status = "approved"
        grant = Grant(
            dataset_id=dataset.id, user_id=request.user_id, expires_at=_end_of(body.expires)
        )
        _grant(db, grant, actor)
    else:
        request.status = "refused"
        event = audit.AccessRefused(
            dataset_id=dataset.id, request_id=request.id, reason=body.reason
        )
        audit.record(db, actor.id, event)
    mail.info("to=%s subject=Access %s", requester.email if requester else "-", request.status)
    return _named(RequestOut, request, requester)


@router.post("/{dataset_id}/grants", status_code=201)
def create_grant(body: NewGrant, steward: Steward, db: DB) -> GrantOut:
    """To one person (by email) or everyone with an email in a domain."""
    dataset, actor = steward
    expires_at = _end_of(body.expires)
    if isinstance(body, ToDomain):  # an organisation's own domain, never one anyone can join
        known = select(OrganisationDomain).where(OrganisationDomain.domain == body.domain)
        if db.scalar(known.limit(1)) is None:
            raise HTTPException(422, "domain_not_registered")
        grant = Grant(dataset_id=dataset.id, domain=body.domain, expires_at=expires_at)
        return _grant(db, grant, actor)
    user_id = db.scalar(select(User.id).where(User.email == body.email))
    if user_id is None:
        raise HTTPException(404, "user_not_found")
    return _grant(db, Grant(dataset_id=dataset.id, user_id=user_id, expires_at=expires_at), actor)


@router.get("/{dataset_id}/grants")
def list_grants(steward: Steward, db: DB) -> list[GrantOut]:
    """Who has been granted access to this dataset, and until when."""
    dataset = steward[0]
    query = select(Grant, User).outerjoin(User, User.id == Grant.user_id)
    query = query.where(Grant.dataset_id == dataset.id).order_by(Grant.expires_at)
    return [_named(GrantOut, g, u) for g, u in db.execute(query)]


@router.delete("/{dataset_id}/grants/{grant_id}", status_code=204)
def revoke_grant(grant_id: UUID, steward: Steward, db: DB) -> None:
    """Remove a grant at once."""
    dataset, actor = steward
    found = db.get(Grant, grant_id)
    if found is None or found.dataset_id != dataset.id:
        raise HTTPException(404, "grant_not_found")
    db.delete(found)
    audit.record(db, actor.id, audit.AccessRevoked(dataset_id=dataset.id, grant_id=grant_id))


@router.put("/{dataset_id}/embargo")
def set_embargo(body: Embargo, steward: Steward, db: DB) -> Embargo:
    """Hold back the data (not the record) until a date, with a reason."""
    dataset, actor = steward
    dataset.embargo_until, dataset.embargo_reason = body.until, body.reason
    audit.record(
        db,
        actor.id,
        audit.EmbargoChanged(dataset_id=dataset.id, until=body.until, reason=body.reason),
    )
    return body


@router.delete("/{dataset_id}/embargo", status_code=204)
def lift_embargo(steward: Steward, db: DB) -> None:
    """Lifting is always a person's decision, never the date's."""
    dataset, actor = steward
    dataset.embargo_until = dataset.embargo_reason = None
    audit.record(db, actor.id, audit.EmbargoChanged(dataset_id=dataset.id, until=None, reason=None))
