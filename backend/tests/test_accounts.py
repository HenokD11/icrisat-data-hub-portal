"""Journeys: invitation to signed-in contributor, sessions, tokens, admin access changes."""

import logging
from datetime import datetime
from uuid import uuid4

import pytest
from conftest import API, PASSWORD, audited, invite_and_activate, new_client, sign_in, signed_up
from fastapi.testclient import TestClient
from sqlalchemy import text

from hub.app import app
from hub.cli import bootstrap_admin
from hub.db import engine
from hub.security import SESSION_IDLE, TOKEN_FAILURES_PER_IP
from hub.settings import settings


def _bearer(token: str) -> TestClient:
    client = new_client()
    client.headers["authorization"] = f"Bearer {token}"
    return client


def test_invited_contributor_signs_in_and_uses_a_personal_token(admin: TestClient) -> None:
    ana = signed_up(admin, "ana@icrisat.org")
    me = ana.get(f"{API}/auth/me").json()
    assert me["access"] == {"role": "contributor"}
    assert me["csrf_token"] == ana.headers["x-csrf-token"]

    created = ana.post(f"{API}/auth/tokens", json={"name": "laptop"}).json()
    bearer = _bearer(created["token"])
    assert bearer.get(f"{API}/auth/me").json()["csrf_token"] is None
    assert bearer.get(f"{API}/auth/tokens").status_code == 403  # tokens cannot manage tokens
    assert ana.get(f"{API}/auth/tokens").json()[0]["last_used_at"] is not None

    assert ana.delete(f"{API}/auth/tokens/{created['id']}").status_code == 204
    assert bearer.get(f"{API}/auth/me").status_code == 401


def test_an_invitation_works_once_and_not_after_it_expires(admin: TestClient) -> None:
    token = admin.post(f"{API}/admin/invitations", json={"email": "bo@icrisat.org"}).json()["token"]
    body = {"token": token, "name": "Bo", "password": PASSWORD}
    with engine().begin() as connection:
        connection.execute(text("UPDATE invitations SET expires_at = now() - interval '1 minute'"))
    assert new_client().post(f"{API}/auth/activate", json=body).status_code == 400

    invite_and_activate(admin, "cy@icrisat.org")
    assert (
        admin.post(f"{API}/admin/invitations", json={"email": "CY@icrisat.org"}).status_code == 409
    )


def test_sessions_need_csrf_for_changes_and_end_on_logout(admin: TestClient) -> None:
    csrf = admin.headers.pop("x-csrf-token")
    assert admin.post(f"{API}/auth/tokens", json={"name": "x"}).status_code == 403
    assert admin.get(f"{API}/auth/me").status_code == 200  # reads need no CSRF
    admin.headers["x-csrf-token"] = csrf
    assert admin.post(f"{API}/auth/logout").status_code == 204
    assert admin.get(f"{API}/auth/me").status_code == 401


def test_disabling_ends_every_way_in_and_enabling_needs_an_explicit_role(
    admin: TestClient,
) -> None:
    user_id = invite_and_activate(admin, "di@icrisat.org")
    di = sign_in("di@icrisat.org")
    secret = di.post(f"{API}/auth/tokens", json={"name": "ci"}).json()["token"]

    disable = {"access": {"role": "disabled"}}
    assert admin.patch(f"{API}/admin/users/{user_id}", json=disable).status_code == 200
    assert di.get(f"{API}/auth/me").status_code == 401
    bearer = new_client()
    bearer.headers["authorization"] = f"Bearer {secret}"
    assert bearer.get(f"{API}/auth/me").status_code == 401
    assert (
        new_client()
        .post(f"{API}/auth/login", json={"email": "di@icrisat.org", "password": PASSWORD})
        .status_code
        == 401
    )

    enable = {"access": {"role": "contributor"}}
    assert admin.patch(f"{API}/admin/users/{user_id}", json=enable).status_code == 200
    assert sign_in("di@icrisat.org").get(f"{API}/auth/me").json()["access"]["role"] == "contributor"


def test_only_admins_govern_and_the_last_admin_stays(admin: TestClient) -> None:
    me = admin.get(f"{API}/auth/me").json()
    demote = {"access": {"role": "contributor"}}
    assert (
        admin.patch(f"{API}/admin/users/{me['id']}", json=demote).json()["error"]["code"]
        == "last_admin"
    )

    user_id = invite_and_activate(admin, "ed@icrisat.org")
    ed = sign_in("ed@icrisat.org")
    assert ed.get(f"{API}/admin/users").status_code == 403
    promote = {"access": {"role": "admin"}}
    assert admin.patch(f"{API}/admin/users/{user_id}", json=promote).status_code == 200
    assert ed.get(f"{API}/admin/users").status_code == 200
    assert admin.patch(f"{API}/admin/users/{me['id']}", json=demote).status_code == 200
    assert admin.get(f"{API}/admin/users").status_code == 403  # re-checked on every request


def test_access_changes_are_audited_with_before_and_after(admin: TestClient) -> None:
    user_id = invite_and_activate(admin, "fa@icrisat.org")
    admin.patch(f"{API}/admin/users/{user_id}", json={"access": {"role": "admin"}})
    assert audited("access_changed")[-1] == {
        "user_id": user_id,
        "before": {"role": "contributor"},
        "after": {"role": "admin"},
    }
    with engine().connect() as connection, pytest.raises(Exception, match="append-only"):
        connection.execute(text("DELETE FROM audit_events"))


def test_the_first_admin_is_created_once() -> None:
    bootstrap_admin("one@icrisat.org", "One", PASSWORD)
    with pytest.raises(SystemExit):
        bootstrap_admin("two@icrisat.org", "Two", PASSWORD)


@pytest.mark.usefixtures("admin")  # the account a page elsewhere would sign the visitor into
def test_a_sign_in_from_another_site_is_refused() -> None:
    """A page elsewhere must not sign a visitor into an account of its choosing."""
    body = {"email": "admin@icrisat.org", "password": PASSWORD}
    foreign = new_client().post(
        f"{API}/auth/login", json=body, headers={"Origin": "https://evil.example"}
    )
    assert (foreign.status_code, foreign.json()["error"]["code"]) == (403, "foreign_origin")
    ours = {"Origin": settings().public_url}
    assert new_client().post(f"{API}/auth/login", json=body, headers=ours).status_code == 200


def test_admin_routes_need_a_session_and_manage_invitations(
    admin: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="hub.mail")
    bearer = _bearer(admin.post(f"{API}/auth/tokens", json={"name": "ops"}).json()["token"])
    for path in ("users", "organisations", "invitations"):
        refused = bearer.get(f"{API}/admin/{path}")
        assert (refused.status_code, refused.json()["error"]["code"]) == (403, "session_required")
    admin.post(f"{API}/admin/organisations", json={"name": "ICRISAT"})
    assert [o["name"] for o in admin.get(f"{API}/admin/organisations").json()] == ["ICRISAT"]

    invited = admin.post(f"{API}/admin/invitations", json={"email": "gu@icrisat.org"}).json()
    assert "to=gu@icrisat.org subject=Invitation" in caplog.text
    assert invited["token"] not in caplog.text  # the link works like a password
    signed_up(admin, "hu@icrisat.org")  # used invitations leave the list
    [pending] = admin.get(f"{API}/admin/invitations").json()
    expires = datetime.fromisoformat(pending.pop("expires_at"))
    assert expires == datetime.fromisoformat(invited["expires_at"])
    assert pending == {"id": invited["id"], "email": "gu@icrisat.org"}  # no token or key
    assert admin.delete(f"{API}/admin/invitations/{invited['id']}").status_code == 204
    assert admin.get(f"{API}/admin/invitations").json() == []
    assert admin.delete(f"{API}/admin/invitations/{invited['id']}").status_code == 404
    body = {"token": invited["token"], "name": "Gu", "password": PASSWORD}
    assert new_client().post(f"{API}/auth/activate", json=body).status_code == 400


def test_an_expired_token_and_an_idle_session_are_refused(admin: TestClient) -> None:
    ha = signed_up(admin, "ha@icrisat.org")
    token = ha.post(f"{API}/auth/tokens", json={"name": "ci"}).json()["token"]
    with engine().begin() as connection:
        connection.execute(text("UPDATE api_tokens SET expires_at = now() - interval '1 minute'"))
    assert _bearer(token).get(f"{API}/auth/me").status_code == 401
    mcp = TestClient(app, base_url=settings().public_url, client=(uuid4().hex, 50000))
    listing = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    assert (
        mcp.post("/mcp", json=listing, headers={"authorization": f"Bearer {token}"}).status_code
        == 401
    )

    idle = text("UPDATE sessions SET seen_at = now() - :idle - interval '1 minute'")
    with engine().begin() as connection:  # no sweep has run: the request itself refuses it
        connection.execute(idle, {"idle": SESSION_IDLE})
    assert ha.get(f"{API}/auth/me").status_code == 401


def test_a_session_or_token_that_outlived_a_disable_stays_out(admin: TestClient) -> None:
    user_id = invite_and_activate(admin, "jo@icrisat.org")
    jo = sign_in("jo@icrisat.org")
    bearer = _bearer(jo.post(f"{API}/auth/tokens", json={"name": "ci"}).json()["token"])
    with engine().begin() as connection:  # as if made by requests racing the admin's change
        connection.execute(
            text("UPDATE users SET role = 'disabled' WHERE id = :id"), {"id": user_id}
        )
    assert (jo.get(f"{API}/auth/me").status_code, bearer.get(f"{API}/auth/me").status_code) == (
        401,
        401,
    )
    enable = {"access": {"role": "contributor"}}
    assert admin.patch(f"{API}/admin/users/{user_id}", json=enable).status_code == 200
    assert (jo.get(f"{API}/auth/me").status_code, bearer.get(f"{API}/auth/me").status_code) == (
        401,
        401,
    )


def test_a_valid_token_gets_in_from_an_address_with_many_failures(admin: TestClient) -> None:
    token = admin.post(f"{API}/auth/tokens", json={"name": "ops"}).json()["token"]
    shared = new_client()  # one address, as behind a NAT
    wrong = {"authorization": "Bearer hub_pat_wrong"}
    for _ in range(TOKEN_FAILURES_PER_IP):
        assert shared.get(f"{API}/auth/me", headers=wrong).status_code == 401
    assert shared.get(f"{API}/auth/me", headers=wrong).status_code == 429
    right = {"authorization": f"Bearer {token}"}
    assert shared.get(f"{API}/auth/me", headers=right).status_code == 200
