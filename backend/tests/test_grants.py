"""Journeys (plan M2): access requests with a data use agreement, grants to people and email
domains with expiry and revoke, and embargo that only a person lifts."""

import logging
from datetime import date, timedelta

import anyio
import httpx2
import pytest
from conftest import API, audited, published, signed_up
from fastapi.testclient import TestClient
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from sqlalchemy import text

from hub.app import app
from hub.db import engine
from hub.settings import settings

SOON = str(date.today() + timedelta(days=30))
AGREEMENT = {"purpose": "Yield gap study", "no_reidentification": True, "no_passing_on": True}


def _reads(client: TestClient, at: str) -> bool:
    return client.get(f"{at}/files/plots.csv").status_code == 200


def test_a_request_is_approved_with_an_agreement_and_revoked(
    admin: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="hub.mail")
    ana, _, at = published(admin, "restricted")
    bo = signed_up(admin, "bo@uon.ac.ke")
    assert (bo.get(at).status_code, _reads(bo, at)) == (200, False)  # sees the record only
    assert (
        bo.post(f"{at}/access-requests", json={**AGREEMENT, "no_passing_on": False}).status_code
        == 422
    )
    request = bo.post(f"{at}/access-requests", json=AGREEMENT).json()
    assert bo.post(f"{at}/access-requests", json=AGREEMENT).status_code == 409  # one pending
    nul = {**AGREEMENT, "purpose": "Yield\x00gap"}
    assert bo.post(f"{at}/access-requests", json=nul).status_code == 422
    assert "to=ana@icrisat.org subject=Access request from bo@uon.ac.ke" in caplog.text
    assert bo.get(f"{at}/access-requests").status_code == 403
    [asked] = ana.get(f"{at}/access-requests").json()  # the owner sees who asks
    assert (asked["user_email"], bool(asked["user_name"])) == ("bo@uon.ac.ke", True)

    decide = f"{at}/access-requests/{request['id']}/decision"
    past = str(date.today() - timedelta(days=1))
    assert ana.post(decide, json={"decision": "approve", "expires": past}).status_code == 422
    assert (
        ana.post(decide, json={"decision": "approve", "expires": SOON}).json()["status"]
        == "approved"
    )
    assert _reads(bo, at)
    assert bo.post(f"{at}/access-requests", json=AGREEMENT).status_code == 409  # has access
    [grant] = ana.get(f"{at}/grants").json()
    assert grant["user_email"] == "bo@uon.ac.ke"
    assert ana.delete(f"{at}/grants/{grant['id']}").status_code == 204
    assert not _reads(bo, at)

    requested = [e for e in audited("access_requested") if e["request_id"] == request["id"]]
    assert [e["no_reidentification"] for e in requested] == [True]


def test_a_refusal_a_domain_grant_and_an_expired_grant(admin: TestClient) -> None:
    ana, cora, at = published(admin, "restricted")
    cy = signed_up(admin, "cy@uon.ac.ke")
    request = cy.post(f"{at}/access-requests", json=AGREEMENT).json()
    refusal = {"decision": "refuse", "reason": "Ask the trial PI first."}
    assert (
        cora.post(f"{at}/access-requests/{request['id']}/decision", json=refusal).json()["status"]
        == "refused"
    )
    assert not _reads(cy, at)

    grant = {"kind": "domain", "domain": "UoN.ac.ke", "expires": SOON}
    refused = ana.post(f"{at}/grants", json={**grant, "domain": "gmail.com"})  # anyone can sign up
    assert refused.json()["error"]["code"] == "domain_not_registered"
    assert ana.post(f"{at}/grants", json=grant).status_code == 422  # not yet an organisation's
    admin.post(f"{API}/admin/organisations", json={"name": "UoN", "domains": ["uon.ac.ke"]})
    assert ana.post(f"{at}/grants", json=grant).json()["domain"] == "uon.ac.ke"
    assert _reads(cy, at)
    assert not _reads(signed_up(admin, "dee@other.org"), at)
    with engine().begin() as connection:
        connection.execute(text("UPDATE grants SET expires_at = now() - interval '1 day'"))
    assert not _reads(cy, at)  # an expired grant gives nothing


def test_an_embargo_holds_until_a_person_lifts_it(admin: TestClient) -> None:
    ana, cora, at = published(admin, "open")
    bo = signed_up(admin, "bo@uon.ac.ke")
    assert _reads(bo, at)
    embargo = {"until": SOON, "reason": "Paper under review"}
    assert bo.put(f"{at}/embargo", json=embargo).status_code == 403
    assert cora.put(f"{at}/embargo", json=embargo).status_code == 200
    assert (bo.get(at).json()["embargo_reason"], _reads(bo, at)) == ("Paper under review", False)
    assert _reads(ana, at)  # the owner keeps access

    request = bo.post(f"{at}/access-requests", json=AGREEMENT).json()  # allowed during an embargo
    approve = {"decision": "approve", "expires": SOON}
    ana.post(f"{at}/access-requests/{request['id']}/decision", json=approve)
    assert _reads(bo, at)
    assert ana.delete(f"{at}/embargo").status_code == 204
    assert _reads(signed_up(admin, "eve@other.org"), at)


async def _mcp_refuses(token: str, dataset_id: str) -> list[bool]:
    """Whether preview_table and query_dataset are refused to the token's user."""
    url = settings().public_url
    transport = httpx2.ASGITransport(app=app)
    headers = {"Authorization": f"Bearer {token}"}
    async with (
        app.router.lifespan_context(app),
        httpx2.AsyncClient(transport=transport, base_url=url, headers=headers) as http,
        Client(streamable_http_client(f"{url}/mcp", http_client=http)) as client,
    ):
        preview = await client.call_tool(
            "preview_table", {"dataset_id": dataset_id, "sql_name": "plots"}
        )
        sql = {"dataset_id": dataset_id, "sql": "SELECT count(*) FROM plots"}
        return [preview.is_error, (await client.call_tool("query_dataset", sql)).is_error]


def _every_way_in(bo: TestClient, at: str, token: str) -> list[bool]:
    """DCAT, OAI-PMH, Croissant, the table as Parquet, and MCP preview and query."""
    dataset_id = at.rsplit("/", 1)[1]
    record = {
        "verb": "GetRecord",
        "metadataPrefix": "dim",
        "identifier": f"oai:localhost:{dataset_id}",
    }
    return [
        dataset_id in bo.get(f"{API}/dcat").text,
        'status="deleted"' not in bo.get(f"{API}/oai", params=record).text,
        bo.get(f"{at}/croissant").status_code == 200,
        bo.get(f"{at}/files/plots.csv/tables/0/parquet").status_code == 200,
        *(not refused for refused in anyio.run(_mcp_refuses, token, dataset_id)),
    ]


def test_an_embargo_holds_on_every_way_to_the_data(admin: TestClient) -> None:
    _, cora, at = published(admin, "open")
    bo = signed_up(admin, "bo@uon.ac.ke")
    token = bo.post(f"{API}/auth/tokens", json={"name": "agent"}).json()["token"]
    assert _every_way_in(bo, at, token) == [True] * 6
    assert (
        cora.put(f"{at}/embargo", json={"until": SOON, "reason": "Paper under review"}).status_code
        == 200
    )
    assert _every_way_in(bo, at, token) == [False] * 6
