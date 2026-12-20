"""One database session per request, committed when the route returns without error."""

from collections.abc import Iterator
from functools import cache
from typing import Annotated

from fastapi import Depends, HTTPException
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session

from hub.settings import settings


@cache
def engine() -> Engine:
    return create_engine(
        settings().database_url,
        pool_pre_ping=True,  # a connection dropped by the server is replaced, not handed out
        hide_parameters=True,  # an error's log line never shows the values bound to it
        connect_args={"options": "-c idle_in_transaction_session_timeout=60s"},
    )


def _session() -> Iterator[Session]:
    with Session(engine()) as db:
        yield db
        db.commit()


# scope="function": commit before the response is sent, so a failed commit is a failed request.
DB = Annotated[Session, Depends(_session, scope="function")]


def get_or_404[T](db: Session, model: type[T], key: object, code: str) -> T:
    """The row with this primary key, or 404 with `code`."""
    row = db.get(model, key)
    if row is None:
        raise HTTPException(404, code)
    return row
