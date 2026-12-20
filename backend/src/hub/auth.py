"""Sign-in, sign-out, invitation activation, the caller's profile and personal API tokens."""

from datetime import datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select

from hub import audit
from hub.access import Access, Contributor, access_of
from hub.db import DB
from hub.models import ApiToken, BrowserSession, Invitation, Membership, Organisation, User
from hub.security import (
    COOKIE,
    SESSION_MAX,
    Caller,
    Email,
    Name,
    Password,
    SessionCaller,
    SessionOnly,
    check_password,
    client_ip,
    csrf_token,
    hash_password,
    keyed,
    new_secret,
    now,
)
from hub.settings import settings

LOGIN_FAILURES_PER_IP = 20
LOGIN_FAILURES_PER_EMAIL_AND_IP = 5
ACTIVATION_FAILURES_PER_IP = 10
TOKEN_DAYS_DEFAULT = 30
TOKEN_DAYS_MAX = 90
TOKENS_PER_USER = 20

router = APIRouter(prefix="/auth", tags=["Authentication"])


class Login(BaseModel):
    email: Email
    password: str = Field(max_length=256)


class LoginOut(BaseModel):
    id: UUID
    csrf_token: str


@router.post("/login")
def sign_in(body: Login, request: Request, response: Response, db: DB) -> LoginOut:
    """Start a browser session; send its csrf_token as X-CSRF-Token on writes. Scripts and
    agents use a personal API token instead. A browser on another site is refused, so no page
    elsewhere can sign a visitor into an account of its choosing."""
    origin = request.headers.get("origin")
    if origin is not None and origin != settings().public_url:  # scripts send none
        raise HTTPException(403, "foreign_origin")
    ip, email_key = client_ip(request), keyed("email:" + body.email)
    if (
        audit.recent(db, audit.LoginFailed, ip=ip) >= LOGIN_FAILURES_PER_IP
        or audit.recent(db, audit.LoginFailed, ip=ip, email_key=email_key)
        >= LOGIN_FAILURES_PER_EMAIL_AND_IP
    ):
        raise HTTPException(429, "too_many_attempts")
    user = db.scalar(select(User).where(User.email == body.email, User.role != "disabled"))
    if not check_password(user, body.password) or user is None:
        audit.record_failure(db, audit.LoginFailed(ip=ip, email_key=email_key))
        raise HTTPException(401, "invalid_credentials")
    cookie = new_secret("")
    db.execute(
        delete(BrowserSession).where(
            BrowserSession.user_id == user.id, BrowserSession.created_at < func.now() - SESSION_MAX
        )
    )
    db.add(BrowserSession(key=keyed(cookie), user_id=user.id))
    audit.record(db, user.id, audit.LoggedIn())
    response.set_cookie(  # __Host-: Secure, Path=/, no Domain, always (localhost counts as secure)
        COOKIE,
        cookie,
        max_age=int(SESSION_MAX.total_seconds()),
        secure=True,
        httponly=True,
        samesite="lax",
    )
    return LoginOut(id=user.id, csrf_token=csrf_token(cookie))


@router.post("/logout", status_code=204)
def sign_out(caller: SessionOnly, db: DB, response: Response) -> None:
    """End this browser session."""
    db.execute(delete(BrowserSession).where(BrowserSession.key == keyed(caller.cookie)))
    response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="lax")


class Activate(BaseModel):
    token: str = Field(max_length=200)
    name: Name
    password: Password


class NewAccount(BaseModel):
    id: UUID
    email: str  # to show which account the invitation made


@router.post("/activate", status_code=201)
def activate_account(body: Activate, request: Request, db: DB) -> NewAccount:
    """Turn an invitation into a Contributor account. Sign in afterwards."""
    ip = client_ip(request)
    if audit.recent(db, audit.ActivationFailed, ip=ip) >= ACTIVATION_FAILURES_PER_IP:
        raise HTTPException(429, "too_many_attempts")
    invitation = db.scalar(select(Invitation).where(Invitation.key == keyed(body.token)))
    if invitation is None or invitation.expires_at <= now():
        audit.record_failure(db, audit.ActivationFailed(ip=ip))
        raise HTTPException(400, "invalid_invitation")
    user = User(
        email=invitation.email,
        name=body.name,
        password_hash=hash_password(body.password),
        role=Contributor().role,
    )
    db.add(user)
    db.delete(invitation)
    db.flush()
    audit.record(db, user.id, audit.Activated(invitation_id=invitation.id))
    return NewAccount(id=user.id, email=user.email)


class OrganisationRef(BaseModel):
    id: UUID
    name: str


class Me(BaseModel):
    id: UUID
    email: str
    name: str
    access: Access
    organisations: list[OrganisationRef]
    csrf_token: str | None  # for a browser session; None for a token caller


@router.get("/me")
def get_me(caller: Caller, db: DB) -> Me:
    """The caller's account, access and organisations, and the session's CSRF token again."""
    user = caller.user
    organisations = db.execute(
        select(Organisation.id, Organisation.name)
        .join(Membership)
        .where(Membership.user_id == user.id)
        .order_by(Organisation.name)
    )
    csrf = csrf_token(caller.cookie) if isinstance(caller, SessionCaller) else None
    return Me(
        id=user.id,
        email=user.email,
        name=user.name,
        access=access_of(db, user),
        organisations=[OrganisationRef(id=i, name=n) for i, n in organisations],
        csrf_token=csrf,
    )


class NewToken(BaseModel):
    name: Name
    days: Annotated[int, Field(ge=1, le=TOKEN_DAYS_MAX)] = TOKEN_DAYS_DEFAULT


class TokenOut(BaseModel):
    id: UUID
    name: str
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None


class CreatedToken(TokenOut):
    token: str  # shown once


@router.get("/tokens")
def list_tokens(caller: SessionOnly, db: DB) -> list[TokenOut]:
    """The caller's personal API tokens (never their secrets); browser session only."""
    tokens = db.scalars(
        select(ApiToken).where(ApiToken.user_id == caller.user.id).order_by(ApiToken.created_at)
    )
    return [TokenOut.model_validate(t, from_attributes=True) for t in tokens]


@router.post("/tokens", status_code=201)
def create_token(body: NewToken, caller: SessionOnly, db: DB) -> CreatedToken:
    """A personal API token for scripts and agents, shown once; browser session only."""
    count = db.scalar(select(func.count()).where(ApiToken.user_id == caller.user.id))
    if count is not None and count >= TOKENS_PER_USER:
        raise HTTPException(409, "token_limit")
    secret = new_secret("hub_pat_")
    token = ApiToken(
        key=keyed(secret),
        user_id=caller.user.id,
        name=body.name,
        expires_at=now() + timedelta(days=body.days),
    )
    db.add(token)
    db.flush()
    db.refresh(token)
    audit.record(db, caller.user.id, audit.TokenCreated(token_id=token.id))
    return CreatedToken(
        **TokenOut.model_validate(token, from_attributes=True).model_dump(), token=secret
    )


@router.delete("/tokens/{token_id}", status_code=204)
def revoke_token(token_id: UUID, caller: SessionOnly, db: DB) -> None:
    """Revoke one of the caller's API tokens at once."""
    token = db.get(ApiToken, token_id)
    if token is None or token.user_id != caller.user.id:
        raise HTTPException(404, "token_not_found")
    db.delete(token)
    audit.record(db, caller.user.id, audit.TokenRevoked(token_id=token_id))
