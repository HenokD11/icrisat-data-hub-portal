"""Admin: list users, change a user's access and affiliations, invite, list and revoke invitations.

Every route takes AdminUser, which holds the admin lock and re-checks the actor inside it.
"""

import logging
from datetime import datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from hub import audit
from hub.access import Access, access_of, set_access
from hub.db import DB, get_or_404
from hub.models import Invitation, Membership, Organisation, User
from hub.security import AdminUser, Email, keyed, new_secret, now

INVITATION_LIFETIME = timedelta(days=7)

router = APIRouter(prefix="/admin", tags=["Administration"])
mail = logging.getLogger("hub.mail")


class UserOut(BaseModel):
    id: UUID
    email: str
    name: str
    access: Access
    organisation_ids: list[UUID]


class UserChange(BaseModel):
    """Only the fields sent change. A disabled user is re-enabled by sending a new access."""

    access: Access | None = None
    organisation_ids: list[UUID] | None = None


def _out(db: Session, user: User) -> UserOut:
    orgs = db.scalars(select(Membership.organisation_id).where(Membership.user_id == user.id))
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        access=access_of(db, user),
        organisation_ids=sorted(orgs),
    )


@router.get("/users")
def list_users(_: AdminUser, db: DB) -> list[UserOut]:
    """Every account with its access and organisations; admins only."""
    # ponytail: one query per user; paginate and batch when there are thousands of users.
    return [_out(db, u) for u in db.scalars(select(User).order_by(User.email))]


@router.patch("/users/{user_id}")
def change_user(user_id: UUID, body: UserChange, admin: AdminUser, db: DB) -> UserOut:
    """Change a user's access (role, curator categories) or organisations; admins only."""
    user = get_or_404(db, User, user_id, "user_not_found")
    if body.access is not None:
        before = access_of(db, user)
        set_access(db, user, body.access)
        audit.record(
            db, admin.id, audit.AccessChanged(user_id=user.id, before=before, after=body.access)
        )
    if body.organisation_ids is not None:
        _set_affiliations(db, user, set(body.organisation_ids))
        audit.record(
            db,
            admin.id,
            audit.AffiliationsChanged(
                user_id=user.id, organisation_ids=sorted(body.organisation_ids)
            ),
        )
    db.flush()
    return _out(db, user)


def _set_affiliations(db: Session, user: User, ids: set[UUID]) -> None:
    active = db.scalar(select(func.count()).where(Organisation.id.in_(ids), Organisation.active))
    if active != len(ids):
        raise HTTPException(409, "organisation_unavailable")
    db.execute(delete(Membership).where(Membership.user_id == user.id))
    db.add_all(Membership(user_id=user.id, organisation_id=o) for o in ids)


class Invite(BaseModel):
    email: Email


class Pending(BaseModel):
    id: UUID
    email: str
    expires_at: datetime


class InvitationOut(BaseModel):
    id: UUID
    token: str  # shown once; send it to the invitee
    expires_at: datetime


@router.get("/invitations")
def list_invitations(_: AdminUser, db: DB) -> list[Pending]:
    """Invitations not yet used, expired ones included; admins only. Never the link."""
    query = select(Invitation).order_by(Invitation.expires_at)
    return [Pending.model_validate(i, from_attributes=True) for i in db.scalars(query)]


@router.post("/invitations", status_code=201)
def invite_user(body: Invite, admin: AdminUser, db: DB) -> InvitationOut:
    """Invite an email address; the returned token activates a Contributor account."""
    if db.scalar(select(User.id).where(User.email == body.email)):
        raise HTTPException(409, "user_exists")
    secret = new_secret("hub_inv_")
    invitation = Invitation(
        key=keyed(secret), email=body.email, expires_at=now() + INVITATION_LIFETIME
    )
    db.add(invitation)
    db.flush()
    audit.record(db, admin.id, audit.Invited(invitation_id=invitation.id))
    mail.info("to=%s subject=Invitation", body.email)  # never the link: it works like a password
    return InvitationOut(id=invitation.id, token=secret, expires_at=invitation.expires_at)


@router.delete("/invitations/{invitation_id}", status_code=204)
def revoke_invitation(invitation_id: UUID, admin: AdminUser, db: DB) -> None:
    """Cancel an invitation before it is used."""
    invitation = get_or_404(db, Invitation, invitation_id, "invitation_not_found")
    db.delete(invitation)
    audit.record(db, admin.id, audit.InvitationRevoked(invitation_id=invitation_id))
