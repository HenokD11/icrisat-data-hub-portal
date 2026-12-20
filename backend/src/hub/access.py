"""A user's access: one discriminated union over users.role (+ a curator's categories)."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from hub.models import ApiToken, BrowserSession, Category, CuratorCategory, User


class Disabled(BaseModel):
    role: Literal["disabled"] = "disabled"


class Contributor(BaseModel):
    role: Literal["contributor"] = "contributor"


class Curator(BaseModel):
    role: Literal["curator"] = "curator"
    category_ids: list[UUID] = []  # may be empty: the role alone grants nothing


class Admin(BaseModel):
    role: Literal["admin"] = "admin"


Access = Annotated[Disabled | Contributor | Curator | Admin, Field(discriminator="role")]


def access_of(db: Session, user: User) -> Access:
    match user.role:
        case "disabled":
            return Disabled()
        case "contributor":
            return Contributor()
        case "admin":
            return Admin()
        case "curator":
            query = select(CuratorCategory.category_id).where(CuratorCategory.user_id == user.id)
            return Curator(category_ids=sorted(db.scalars(query)))


def set_access(db: Session, user: User, access: Access) -> None:
    """Replace the user's access. The caller holds the admin lock (last-Admin check)."""
    admins = db.scalar(select(func.count()).where(User.role == "admin"))
    if user.role == "admin" and access.role != "admin" and admins == 1:
        raise HTTPException(409, "last_admin")
    was_disabled, user.role = user.role == "disabled", access.role
    db.execute(delete(CuratorCategory).where(CuratorCategory.user_id == user.id))
    if isinstance(access, Curator):
        ids = set(access.category_ids)
        _require_active_categories(db, ids)
        db.add_all(CuratorCategory(user_id=user.id, category_id=c) for c in ids)
    # A disabled account keeps no way in; a session or token made by a request racing the
    # disable is refused meanwhile (hub.security) and ended here when the account is enabled.
    if isinstance(access, Disabled) or was_disabled:
        db.execute(delete(BrowserSession).where(BrowserSession.user_id == user.id))
        db.execute(delete(ApiToken).where(ApiToken.user_id == user.id))


def _require_active_categories(db: Session, ids: set[UUID]) -> None:
    query = select(func.count()).where(Category.id.in_(ids), Category.active)
    if db.scalar(query) != len(ids):
        raise HTTPException(409, "category_unavailable")
