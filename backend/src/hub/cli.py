"""python -m hub.cli bootstrap-admin EMAIL NAME: create the first Admin (refused if one exists)."""

import sys
from getpass import getpass

from pydantic import BaseModel
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from hub import audit
from hub.db import engine
from hub.models import User
from hub.security import ADMIN_LOCK, Email, Name, Password, hash_password


class FirstAdmin(BaseModel):
    email: Email
    name: Name
    password: Password


def bootstrap_admin(email: str, name: str, password: str) -> None:
    first = FirstAdmin(email=email, name=name, password=password)
    with Session(engine()) as db, db.begin():
        db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": ADMIN_LOCK})
        if db.scalar(select(User.id).where(User.role == "admin")):
            sys.exit("An Admin already exists; use the admin API instead.")
        user = User(
            email=first.email,
            name=first.name,
            password_hash=hash_password(first.password),
            role="admin",
        )
        db.add(user)
        db.flush()
        audit.record(db, None, audit.AdminBootstrapped(user_id=user.id))


if __name__ == "__main__":
    if sys.argv[1:2] != ["bootstrap-admin"] or len(sys.argv) != 4:  # noqa: PLR2004
        sys.exit(__doc__)
    bootstrap_admin(sys.argv[2], sys.argv[3], getpass("Password (15+ characters): "))
