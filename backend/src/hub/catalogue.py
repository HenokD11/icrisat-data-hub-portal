"""Categories and organisation names: listed to anyone; categories managed by Admins.

Deactivating a category removes its curators; reactivating restores none (Henok, PR #15).
"""

from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import delete, select

from hub import audit
from hub.db import DB, get_or_404
from hub.models import Category, CuratorCategory, Organisation
from hub.security import AdminUser, Name, Viewer

router = APIRouter(tags=["Catalogue"])


class CategoryIn(BaseModel):
    name: Name


class CategoryChange(BaseModel):
    name: Name | None = None
    active: bool | None = None


class CategoryOut(BaseModel):
    id: UUID
    name: str
    active: bool


def _out(category: Category) -> CategoryOut:
    return CategoryOut(id=category.id, name=category.name, active=category.active)


@router.get("/categories")
def list_categories(viewer: Viewer, db: DB) -> list[CategoryOut]:
    """Listed to anyone, for search filters; admins also see inactive categories."""
    query = select(Category).order_by(Category.name)
    if viewer is None or viewer.role != "admin":
        query = query.where(Category.active)
    return [_out(c) for c in db.scalars(query)]


class Publisher(BaseModel):
    id: UUID
    name: str


@router.get("/organisations")
def list_publishers(db: DB) -> list[Publisher]:
    """Active organisations' names, listed to anyone, for search filters and dataset pages."""
    query = select(Organisation.id, Organisation.name).where(Organisation.active)
    return [Publisher(id=i, name=n) for i, n in db.execute(query.order_by(Organisation.name))]


@router.post("/admin/categories", status_code=201)
def create_category(body: CategoryIn, admin: AdminUser, db: DB) -> CategoryOut:
    """Add a category that datasets are filed under and curators review; admins only."""
    category = Category(name=body.name, active=True)
    db.add(category)
    db.flush()
    audit.record(
        db,
        admin.id,
        audit.CategoryChanged(category_id=category.id, active=True, removed_curators=[]),
    )
    return _out(category)


@router.patch("/admin/categories/{category_id}")
def change_category(
    category_id: UUID, body: CategoryChange, admin: AdminUser, db: DB
) -> CategoryOut:
    """Rename or deactivate a category; admins only."""
    category = get_or_404(db, Category, category_id, "category_not_found")
    category.name = body.name or category.name
    category.active = category.active if body.active is None else body.active
    removed: list[UUID] = []
    if not category.active:
        curators = delete(CuratorCategory).where(CuratorCategory.category_id == category.id)
        removed = sorted(db.scalars(curators.returning(CuratorCategory.user_id)))
    db.flush()
    event = audit.CategoryChanged(
        category_id=category.id, active=category.active, removed_curators=removed
    )
    audit.record(db, admin.id, event)
    return _out(category)
