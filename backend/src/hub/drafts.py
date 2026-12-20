"""Starting a dataset and editing its draft; the owner's own list."""

from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import ColumnElement, exists, select, tuple_
from sqlalchemy.orm import aliased

from hub import audit
from hub.datasets import DatasetOut, dataset_out, dataset_outs, label, versions
from hub.db import DB
from hub.gates import OwnDraft
from hub.metadata import Metadata
from hub.models import Category, Dataset, DatasetVersion, Membership, Organisation
from hub.security import Caller

router = APIRouter(prefix="/datasets", tags=["Datasets"])


DATASETS_PER_DAY = 50  # per user, admins aside


class NewDataset(BaseModel):
    organisation_id: UUID  # one of the caller's active organisations


@router.post("", status_code=201)
def register_dataset(body: NewDataset, caller: Caller, db: DB) -> DatasetOut:
    """Start a new dataset as an empty draft in one of the caller's organisations."""
    limited = caller.user.role != "admin"  # an admin can do anything already
    if limited and audit.today(db, caller.user.id, audit.DatasetRegistered) >= DATASETS_PER_DAY:
        raise HTTPException(429, "too_many_datasets")
    member = db.scalar(
        select(Membership)
        .join(Organisation)
        .where(Membership.user_id == caller.user.id, Organisation.id == body.organisation_id)
        .where(Organisation.active)
    )
    if member is None:
        raise HTTPException(409, "not_a_member")
    dataset = Dataset(owner_id=caller.user.id, organisation_id=body.organisation_id)
    db.add(dataset)
    db.flush()
    db.add(DatasetVersion(dataset_id=dataset.id, major=1, minor=0, status="draft", document={}))
    db.flush()
    audit.record(db, caller.user.id, audit.DatasetRegistered(dataset_id=dataset.id))
    return dataset_out(db, dataset, versions(db, dataset)[0])


def _newest() -> ColumnElement[bool]:
    """No other version of the dataset is newer."""
    later = aliased(DatasetVersion)
    newer = tuple_(later.major, later.minor) > tuple_(DatasetVersion.major, DatasetVersion.minor)
    return ~exists().where(later.dataset_id == DatasetVersion.dataset_id, newer)


@router.get("")
def list_my_datasets(caller: Caller, db: DB) -> list[DatasetOut]:
    """The caller's own datasets, each at its newest version, oldest first."""
    query = select(Dataset, DatasetVersion).join(DatasetVersion)
    query = query.where(Dataset.owner_id == caller.user.id, _newest())
    return dataset_outs(db, [(d, v) for d, v in db.execute(query.order_by(Dataset.created_at))])


@router.put("/{dataset_id}/draft")
def save_draft(body: Metadata, draft: OwnDraft, db: DB) -> DatasetOut:
    """Replace the draft's metadata (the whole document). Only the owner edits."""
    dataset, version = draft
    if body.category_id and not db.scalar(
        select(Category.active).where(Category.id == body.category_id)
    ):
        raise HTTPException(409, "category_unavailable")
    version.document = body.model_dump(mode="json", exclude_none=True)
    db.flush()
    event = audit.DraftSaved(dataset_id=dataset.id, version=label(version))
    audit.record(db, dataset.owner_id, event)
    return dataset_out(db, dataset, version)
