"""The audit log: one typed event per kind (named by `type`), and failure counts for rate limits.

Events carry identifiers, never names or emails; the only free text is what people write as
reasons, purposes, AI tool arguments and AI client names. Dataset events live in
`dataset_events`.
"""

from datetime import timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from hub.access import Access
from hub.dataset_events import *  # noqa: F403  # re-exported: callers write audit.FileAdded
from hub.dataset_events import Event
from hub.models import AuditEvent

WINDOW = timedelta(minutes=15)
DAY = timedelta(days=1)


class LoginFailed(Event):
    type = "login_failed"
    ip: str
    email_key: str  # HMAC of the email, so the log holds no address


class LoggedIn(Event):
    type = "logged_in"


class TokenRejected(Event):
    type = "token_rejected"
    ip: str


class ActivationFailed(Event):
    type = "activation_failed"
    ip: str


class TokenCreated(Event):
    type = "token_created"
    token_id: UUID


class TokenRevoked(Event):
    type = "token_revoked"
    token_id: UUID


class Invited(Event):
    type = "invited"
    invitation_id: UUID


class InvitationRevoked(Event):
    type = "invitation_revoked"
    invitation_id: UUID


class Activated(Event):
    type = "activated"
    invitation_id: UUID


class AccessChanged(Event):
    type = "access_changed"
    user_id: UUID
    before: Access
    after: Access


class AffiliationsChanged(Event):
    type = "affiliations_changed"
    user_id: UUID
    organisation_ids: list[UUID]


class OrganisationChanged(Event):
    type = "organisation_changed"
    organisation_id: UUID
    active: bool
    removed_members: list[UUID]


class CategoryChanged(Event):
    type = "category_changed"
    category_id: UUID
    active: bool
    removed_curators: list[UUID]


class ToolCalled(Event):
    """An AI tool call, refused or not; `arguments` holds the caller's text, SQL included."""

    type = "tool_called"
    tool: str
    caller: str  # the token id, or "anonymous:" and the address; rate limits count per caller
    client: str | None  # the MCP client's "name/version", as it declares itself; None: not sent
    arguments: dict[str, str]


class AdminBootstrapped(Event):
    type = "admin_bootstrapped"
    user_id: UUID


Failure = LoginFailed | TokenRejected | ActivationFailed


def record(db: Session, actor_id: UUID | None, event: Event) -> None:
    db.add(AuditEvent(actor_id=actor_id, type=event.type, data=event.model_dump(mode="json")))


def record_failure(db: Session, event: Failure) -> None:
    """Commit the failure now: the request is about to fail and roll back everything else."""
    record(db, None, event)
    db.commit()


def recent(db: Session, kind: type[Failure | ToolCalled], **match: str) -> int:
    """Events of this kind in the last WINDOW whose data matches every given field."""
    query = select(func.count()).where(
        AuditEvent.type == kind.type,
        AuditEvent.at > func.now() - WINDOW,
        *(AuditEvent.data[field].astext == value for field, value in match.items()),
    )
    return db.scalar(query) or 0


def today(db: Session, actor_id: UUID, kind: type[Event], summed: str | None = None) -> int:
    """How many events of this kind the actor caused in the last day, or the total of one of
    their numeric fields (such as a file's size)."""
    value = func.sum(AuditEvent.data[summed].as_integer()) if summed else func.count()
    query = select(value).where(
        AuditEvent.type == kind.type,
        AuditEvent.actor_id == actor_id,
        AuditEvent.at > func.now() - DAY,
    )
    return db.scalar(query) or 0
