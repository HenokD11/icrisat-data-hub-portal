"""Nightly clean-up, run as `python -m hub.sweep`. Removes stored bytes that no file points at
(left by removed or replaced files and by failed uploads), their Parquet copies and any
temporary file, once a day old so nothing in flight is touched; and expired sign-in sessions.

ponytail: one process at a time; a scheduler on the host runs it.
"""

import re
import time
from collections.abc import Callable
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.orm import Session

from hub.db import engine
from hub.models import BrowserSession, DatasetFile
from hub.security import SESSION_IDLE, SESSION_MAX
from hub.settings import settings

AGE = timedelta(days=1)
STORED = re.compile(r"([0-9a-f]{64})(\.\d+\.parquet)?")  # anything else there is temporary


def _unwanted(path: Path, kept: Callable[[str], bool], cutoff: float) -> bool:
    stored = STORED.fullmatch(path.name)
    return path.is_file() and path.stat().st_mtime < cutoff and not (stored and kept(stored[1]))


def sweep() -> int:
    """Returns how many files were removed."""
    with Session(engine()) as db, db.begin():
        kept = set(db.scalars(select(DatasetFile.sha256)))
        expired = or_(
            BrowserSession.seen_at < func.now() - SESSION_IDLE,
            BrowserSession.created_at < func.now() - SESSION_MAX,
        )
        db.execute(delete(BrowserSession).where(expired))
    root = settings().files_dir
    cutoff = time.time() - AGE.total_seconds()
    found = [
        p
        for p in [*root.glob("*/*"), *root.glob("*.part")]
        if _unwanted(p, kept.__contains__, cutoff)
    ]
    removed = 0
    with Session(engine()) as db:

        def referenced(digest: str) -> bool:
            return bool(db.scalar(select(exists().where(DatasetFile.sha256 == digest))))

        for path in found:  # asked again just before: the same bytes may have been uploaded since
            if _unwanted(path, referenced, cutoff):
                path.unlink()
                removed += 1
    return removed


if __name__ == "__main__":
    print(f"{sweep()} files removed")  # noqa: T201
