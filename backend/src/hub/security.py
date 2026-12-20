"""Who is calling: a browser session (cookie + CSRF) or a personal API token (bearer).

Secrets are never stored: the database keeps HMAC(HUB_AUTH_SECRET, secret).
"""

import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, HTTPException, Request
from pydantic import StringConstraints
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from hub import audit
from hub.db import DB
from hub.models import ApiToken, BrowserSession, User
from hub.settings import settings

COOKIE = "__Host-hub_session"
SESSION_IDLE = timedelta(hours=12)  # D-02, pending Henok's confirmation
SESSION_MAX = timedelta(days=7)
TOUCH = timedelta(minutes=5)  # seen_at / last_used_at are written at most this often
TOKEN_FAILURES_PER_IP = 30
ADMIN_LOCK = 1  # pg_advisory_xact_lock key serialising every admin change
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    ),
]
Password = Annotated[str, StringConstraints(min_length=15, max_length=256)]
PRINTABLE = r"^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$"  # XML 1.0 has no other control characters
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100, pattern=PRINTABLE)
]
Text = Annotated[  # reasons, purposes, messages
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000, pattern=PRINTABLE)
]

_hasher = PasswordHasher()
_TIMING_DUMMY = _hasher.hash("timing-dummy-password")


def keyed(secret: str) -> str:
    key = settings().hub_auth_secret.encode()
    return hmac.new(key, secret.encode(), "sha256").hexdigest()


def new_secret(prefix: str) -> str:
    return prefix + secrets.token_urlsafe(32)


def now() -> datetime:
    return datetime.now(UTC)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def check_password(user: User | None, password: str) -> bool:
    """Constant work whether or not the user exists; re-hashes outdated parameters."""
    try:
        _hasher.verify(user.password_hash if user else _TIMING_DUMMY, password)
    except VerificationError:
        return False
    if user and _hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    return user is not None


def csrf_token(cookie: str) -> str:
    return keyed("csrf:" + cookie)


def client_ip(request: Request) -> str:
    """Proxy headers are resolved by uvicorn (--forwarded-allow-ips), not here."""
    return request.client.host if request.client else "unknown"


@dataclass(frozen=True)
class SessionCaller:
    user: User
    cookie: str


@dataclass(frozen=True)
class TokenCaller:
    user: User


def _caller(request: Request, db: DB) -> SessionCaller | TokenCaller:
    header = request.headers.get("authorization")
    return by_token(request, db, header) if header else _by_session(request, db)


def by_token(request: Request, db: Session, header: str) -> TokenCaller:
    """A valid token always gets in, so failures from a shared address (NAT) lock out only
    further failures from it."""
    scheme, _, secret = header.partition(" ")
    token = db.scalar(select(ApiToken).where(ApiToken.key == keyed(secret)))
    if scheme.lower() == "bearer" and token is not None and token.expires_at > now():
        if _stale(token.last_used_at):
            token.last_used_at = now()
        return TokenCaller(_enabled(db, token.user_id))
    ip = client_ip(request)
    if audit.recent(db, audit.TokenRejected, ip=ip) >= TOKEN_FAILURES_PER_IP:
        raise HTTPException(429, "too_many_attempts")
    audit.record_failure(db, audit.TokenRejected(ip=ip))
    raise HTTPException(401, "not_authenticated")


def _stale(at: datetime | None) -> bool:
    """Writing the time on every request would hold the row lock until commit, so one user's
    parallel requests would queue behind the slowest."""
    return at is None or now() - at > TOUCH


def _enabled(db: Session, user_id: UUID) -> User:
    """Disabling deletes sessions and tokens, but one made by a request racing it may survive."""
    user = db.get_one(User, user_id)
    if user.role == "disabled":
        raise HTTPException(401, "not_authenticated")
    return user


def _viewer(request: Request, db: DB) -> User | None:
    """The signed-in user, or None for no account. An expired or missing session reads as no
    account, so public pages survive a stale cookie; a bad token is still a 401."""
    if header := request.headers.get("authorization"):
        return by_token(request, db, header).user
    try:
        return _by_session(request, db).user
    except HTTPException as error:
        if error.status_code != 401:  # noqa: PLR2004
            raise
        return None


def _by_session(request: Request, db: Session) -> SessionCaller:
    cookie = request.cookies.get(COOKIE, "")
    session = db.get(BrowserSession, keyed(cookie))
    if session is None or _expired(session):
        raise HTTPException(401, "not_authenticated")
    presented = request.headers.get("x-csrf-token", "")
    if request.method not in SAFE_METHODS and not hmac.compare_digest(
        presented, csrf_token(cookie)
    ):
        raise HTTPException(403, "csrf_failed")
    if _stale(session.seen_at):
        session.seen_at = now()
    return SessionCaller(_enabled(db, session.user_id), cookie)


def _expired(session: BrowserSession) -> bool:
    return now() - session.seen_at > SESSION_IDLE or now() - session.created_at > SESSION_MAX


def _session_only(
    caller: Annotated[SessionCaller | TokenCaller, Depends(_caller)],
) -> SessionCaller:
    if isinstance(caller, TokenCaller):
        raise HTTPException(403, "session_required")
    return caller


def _admin(caller: Annotated[SessionCaller, Depends(_session_only)], db: DB) -> User:
    """Serialise admin changes and re-check the actor inside the lock."""
    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": ADMIN_LOCK})
    db.refresh(caller.user)
    if caller.user.role != "admin":
        raise HTTPException(403, "admin_only")
    return caller.user


Caller = Annotated[SessionCaller | TokenCaller, Depends(_caller)]
Viewer = Annotated[User | None, Depends(_viewer)]  # read routes: anyone, signed in or not
SessionOnly = Annotated[SessionCaller, Depends(_session_only)]
AdminUser = Annotated[User, Depends(_admin)]
