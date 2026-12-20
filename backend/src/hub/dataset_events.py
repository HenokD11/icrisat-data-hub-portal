"""Audit events about datasets: their drafts, files, review, versions and access."""

from datetime import date
from typing import ClassVar
from uuid import UUID

from pydantic import BaseModel


class Event(BaseModel):
    """An audit event; `type` names it in audit_events and is not part of its data."""

    type: ClassVar[str]


class DatasetRegistered(Event):
    type = "dataset_registered"
    dataset_id: UUID


class DraftSaved(Event):
    type = "draft_saved"
    dataset_id: UUID
    version: str


class FileAdded(Event):
    type = "file_added"
    dataset_id: UUID
    name: str
    sha256: str
    size: int


class FileRemoved(Event):
    type = "file_removed"
    dataset_id: UUID
    name: str


class StatusChanged(Event):
    """A publish by a reviewer is the dataset's review record."""

    type = "status_changed"
    dataset_id: UUID
    version: str
    before: str
    after: str
    reason: str | None = None


class MessagePosted(Event):
    type = "message_posted"
    dataset_id: UUID
    message_id: UUID


class DictionaryEdited(Event):
    type = "dictionary_edited"
    dataset_id: UUID
    file: str
    table: int


class VersionStarted(Event):
    type = "version_started"
    dataset_id: UUID
    version: str


class AccessRequested(Event):
    """Carries the data use agreement the requester accepted."""

    type = "access_requested"
    dataset_id: UUID
    request_id: UUID
    purpose: str
    no_reidentification: bool
    no_passing_on: bool


class AccessGranted(Event):
    type = "access_granted"
    dataset_id: UUID
    grant_id: UUID
    grantee: str  # a user id or an email domain


class AccessRefused(Event):
    type = "access_refused"
    dataset_id: UUID
    request_id: UUID
    reason: str | None


class AccessRevoked(Event):
    type = "access_revoked"
    dataset_id: UUID
    grant_id: UUID


class EmbargoChanged(Event):
    type = "embargo_changed"
    dataset_id: UUID
    until: date | None
    reason: str | None


class FileDownloaded(Event):
    type = "file_downloaded"
    dataset_id: UUID
    version: str
    name: str


class LinkAdded(Event):
    type = "link_added"
    dataset_id: UUID
    name: str
    url: str


class AccessLoosened(Event):
    """A curator approved publishing a version less restricted than the last release."""

    type = "access_loosened"
    dataset_id: UUID
    version: str
    before: str
    after: str


class LinkRemoved(Event):
    type = "link_removed"
    dataset_id: UUID
    name: str
