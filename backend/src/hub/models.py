"""Tables. Rows hold current state only; audit_events is the history of every change."""

from datetime import date, datetime
from typing import Any, Literal, get_args
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, MappedColumn, mapped_column

Role = Literal["disabled", "contributor", "curator", "admin"]
VersionStatus = Literal["draft", "submitted", "returned", "published", "withdrawn"]


class Base(DeclarativeBase):
    type_annotation_map = {
        datetime: DateTime(timezone=True),
        dict[str, Any]: JSONB,
        list[dict[str, Any]]: JSONB,
    }


def _fk(target: str, *, primary_key: bool = False, index: bool = False) -> MappedColumn[Any]:
    """A foreign key; the row goes when the row it points at does."""
    return mapped_column(
        ForeignKey(target, ondelete="CASCADE"), primary_key=primary_key, index=index
    )


def _enum(literal: object, name: str) -> Enum:
    """A Literal's values as a text column with a CHECK constraint."""
    return Enum(*get_args(literal), name=name, native_enum=False, create_constraint=True)


class User(Base):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(unique=True)  # stored lower-cased
    name: Mapped[str]
    password_hash: Mapped[str]
    role: Mapped[Role] = mapped_column(_enum(Role, "role"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BrowserSession(Base):
    __tablename__ = "sessions"
    key: Mapped[str] = mapped_column(primary_key=True)  # HMAC of the cookie secret
    user_id: Mapped[UUID] = _fk("users.id", index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    seen_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ApiToken(Base):
    __tablename__ = "api_tokens"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    key: Mapped[str] = mapped_column(unique=True)  # HMAC of the token secret
    user_id: Mapped[UUID] = _fk("users.id", index=True)
    name: Mapped[str]
    expires_at: Mapped[datetime]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_used_at: Mapped[datetime | None]


class Invitation(Base):
    __tablename__ = "invitations"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    key: Mapped[str] = mapped_column(unique=True)  # HMAC of the invitation secret
    email: Mapped[str]
    expires_at: Mapped[datetime]


class Organisation(Base):
    __tablename__ = "organisations"
    __table_args__ = (Index("uq_organisations_name", text("lower(name)"), unique=True),)
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str]
    ror_id: Mapped[str | None] = mapped_column(unique=True)
    is_cgiar: Mapped[bool] = mapped_column(default=False)
    active: Mapped[bool] = mapped_column(default=True)


class OrganisationDomain(Base):
    """A domain may belong to several organisations (cgiar.org): approved by Henok, M2."""

    __tablename__ = "organisation_domains"
    organisation_id: Mapped[UUID] = _fk("organisations.id", primary_key=True)
    domain: Mapped[str] = mapped_column(primary_key=True)


class Membership(Base):
    __tablename__ = "memberships"
    user_id: Mapped[UUID] = _fk("users.id", primary_key=True)
    organisation_id: Mapped[UUID] = _fk("organisations.id", primary_key=True)


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (Index("uq_categories_name", text("lower(name)"), unique=True),)
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str]
    active: Mapped[bool] = mapped_column(default=True)


class CuratorCategory(Base):
    __tablename__ = "curator_categories"
    user_id: Mapped[UUID] = _fk("users.id", primary_key=True)
    category_id: Mapped[UUID] = _fk("categories.id", primary_key=True)


class Dataset(Base):
    """Owned by a user and one of their organisations, chosen at registration (Henok, PR #11)."""

    __tablename__ = "datasets"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    organisation_id: Mapped[UUID] = mapped_column(ForeignKey("organisations.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # In force while the reason is set; the date is shown, it never lifts the embargo by itself.
    embargo_until: Mapped[date | None]
    embargo_reason: Mapped[str | None]


class DatasetVersion(Base):
    """Version major.minor of a dataset; `metadata` is a hub.metadata.Metadata document."""

    __tablename__ = "dataset_versions"
    __table_args__ = (UniqueConstraint("dataset_id", "major", "minor"),)
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    dataset_id: Mapped[UUID] = _fk("datasets.id")
    major: Mapped[int]
    minor: Mapped[int]
    status: Mapped[VersionStatus] = mapped_column(_enum(VersionStatus, "version_status"))
    document: Mapped[dict[str, Any]] = mapped_column("metadata")
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    status_at: Mapped[datetime | None]  # when review last moved it; None: never submitted
    status_reason: Mapped[str | None]  # the reviewer's reason for a return or withdrawal


class DatasetFile(Base):
    """A file in one version; its bytes are stored once under their SHA-256 (hub.files)."""

    __tablename__ = "dataset_files"
    __table_args__ = (  # duplicates.copies: tables @> [{"fingerprint": ...}]
        Index(
            "ix_dataset_files_tables",
            "tables",
            postgresql_using="gin",
            postgresql_ops={"tables": "jsonb_path_ops"},
        ),
    )
    version_id: Mapped[UUID] = _fk("dataset_versions.id", primary_key=True)
    name: Mapped[str] = mapped_column(primary_key=True)
    sha256: Mapped[str] = mapped_column(index=True)  # looked up on every upload and file detail
    size: Mapped[int]
    tables: Mapped[list[dict[str, Any]]]  # hub.describe.TableOut: profile and dictionary
    added_at: Mapped[datetime] = mapped_column(server_default=func.now())


class DatasetLink(Base):
    """Data that lives elsewhere (an API, remote file, database, STAC, COG or Zarr), never copied.
    A credential is named by an environment variable, never stored."""

    __tablename__ = "dataset_links"
    version_id: Mapped[UUID] = _fk("dataset_versions.id", primary_key=True)
    name: Mapped[str] = mapped_column(primary_key=True)
    kind: Mapped[str]
    url: Mapped[str]
    secret_env: Mapped[str | None]
    status: Mapped[str] = mapped_column(server_default="not checked")
    checked_at: Mapped[datetime | None]


class ReviewMessage(Base):
    """The conversation between a dataset's owner and its reviewers, across its versions."""

    __tablename__ = "review_messages"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    dataset_id: Mapped[UUID] = _fk("datasets.id", index=True)
    author_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    at: Mapped[datetime] = mapped_column(server_default=func.now())
    body: Mapped[str]


class Grant(Base):
    """Data access to one dataset for a user or an email domain, until it expires or is revoked."""

    __tablename__ = "grants"
    __table_args__ = (CheckConstraint("(user_id IS NULL) <> (domain IS NULL)", name="one_grantee"),)
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    dataset_id: Mapped[UUID] = _fk("datasets.id", index=True)
    user_id: Mapped[UUID | None] = _fk("users.id")
    domain: Mapped[str | None]
    expires_at: Mapped[datetime]


AccessRequestStatus = Literal["pending", "approved", "refused"]


class AccessRequest(Base):
    """A request for data access; the data use agreement it accepted is in the audit log."""

    __tablename__ = "access_requests"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    dataset_id: Mapped[UUID] = _fk("datasets.id", index=True)
    user_id: Mapped[UUID] = _fk("users.id", index=True)
    purpose: Mapped[str]
    status: Mapped[AccessRequestStatus] = mapped_column(
        _enum(AccessRequestStatus, "request_status")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class AuditEvent(Base):
    """Append-only (database trigger). No foreign keys, so history outlives what it describes."""

    __tablename__ = "audit_events"
    __table_args__ = (Index("ix_audit_events_type_at", "type", "at"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(server_default=func.now())
    actor_id: Mapped[UUID | None]
    type: Mapped[str]
    data: Mapped[dict[str, Any]]
