"""Journey tests against a real PostgreSQL test database (DATABASE_URL must name a *_test db)."""

import io
import os
from collections.abc import Iterator, Mapping
from typing import Any
from uuid import uuid4

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import make_url

from hub.app import app
from hub.cli import bootstrap_admin
from hub.db import engine

API = "/api/v1"
PASSWORD = "correct horse battery staple"
PLOTS = b"plot,yield\n1,2.5\n"
TABLES = (
    "users, sessions, api_tokens, invitations, organisations, organisation_domains, "
    "memberships, categories, curator_categories, datasets, dataset_versions"
)

if not (make_url(os.environ.get("DATABASE_URL", "")).database or "").endswith("_test"):
    pytest.exit("DATABASE_URL must name a database ending in _test", returncode=2)


@pytest.fixture(autouse=True)
def clean_database() -> None:
    """Every table except the append-only audit log; a random client address per client
    keeps failure counts from leaking between tests and runs."""
    with engine().begin() as connection:
        connection.execute(text(f"TRUNCATE {TABLES} CASCADE"))


def new_client() -> TestClient:
    return TestClient(app, base_url="https://testserver", client=(uuid4().hex, 50000))


def sign_in(email: str, password: str = PASSWORD) -> TestClient:
    """A client with a browser session; its CSRF token is sent on every request."""
    client = new_client()
    response = client.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    client.headers["x-csrf-token"] = response.json()["csrf_token"]
    return client


@pytest.fixture
def admin() -> Iterator[TestClient]:
    bootstrap_admin("admin@icrisat.org", "First Admin", PASSWORD)
    with sign_in("admin@icrisat.org") as client:
        yield client


def invite_and_activate(admin: TestClient, email: str) -> str:
    """Returns the new user's id."""
    token = admin.post(f"{API}/admin/invitations", json={"email": email}).json()["token"]
    body = {"token": token, "name": email.split("@", maxsplit=1)[0], "password": PASSWORD}
    response = new_client().post(f"{API}/auth/activate", json=body)
    assert response.status_code == 201, response.text
    assert response.json()["email"] == email
    return response.json()["id"]


def signed_up(admin: TestClient, email: str) -> TestClient:
    """A new user with no organisation or role, signed in."""
    invite_and_activate(admin, email)
    return sign_in(email)


COMPLETE = {
    "title": "Sorghum yield trials, Ethiopia 2024",
    "description": "Plot-level harvest records from on-farm variety trials, one row per plot.",
    "authors": [{"name": "Ana Lemma", "orcid": "0000-0002-1825-0097"}],
    "issue_date": "2025-03-01",
    "type": "Dataset",
    "licence": "CC-BY-4.0",
    "access_level": "open",
    "contact": {"name": "Ana Lemma", "email": "ana@icrisat.org"},
    "personal_data": {"answer": "no"},
    "countries": ["et"],
    "languages": ["amh"],
    "subjects": [{"uri": "http://aims.fao.org/aos/agrovoc/c_7249", "label": "sorghum"}],
    "place": {"kind": "bbox", "west": 33, "south": 3, "east": 48, "north": 15},
    "start_date": "2024-06-01",
    "end_date": "2024-12-31",
}


def contributor(admin: TestClient) -> tuple[TestClient, str, str]:
    """Ana, a contributor affiliated with ICRISAT, plus the organisation and a category id."""
    org = admin.post(f"{API}/admin/organisations", json={"name": "ICRISAT"}).json()["id"]
    category = admin.post(f"{API}/admin/categories", json={"name": "Crops"}).json()["id"]
    user_id = invite_and_activate(admin, "ana@icrisat.org")
    admin.patch(f"{API}/admin/users/{user_id}", json={"organisation_ids": [org]})
    return sign_in("ana@icrisat.org"), org, category


def xlsx(sheets: dict[str, list[list[object]]]) -> bytes:
    """A real workbook with one sheet per entry."""
    book = openpyxl.Workbook()
    for title, rows in sheets.items():
        sheet = book.create_sheet(title)
        for row in rows:
            sheet.append(row)
    del book["Sheet"]
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def curator(admin: TestClient, email: str, category: str) -> TestClient:
    user_id = invite_and_activate(admin, email)
    access = {"role": "curator", "category_ids": [category]}
    assert admin.patch(f"{API}/admin/users/{user_id}", json={"access": access}).status_code == 200
    return sign_in(email)


def move(client: TestClient, at: str, action: str, **extra: str) -> int:
    return client.post(f"{at}/status", json={"action": action, **extra}).status_code


def new_dataset(client: TestClient, org: str) -> str:
    """The path of a new, empty draft."""
    created = client.post(f"{API}/datasets", json={"organisation_id": org})
    return f"{API}/datasets/{created.json()['id']}"


Team = tuple[TestClient, TestClient, str, str]  # Ana, Cora, the organisation and category


def team(admin: TestClient) -> Team:
    """Ana, a contributor, and Cora, curator of Ana's category."""
    ana, org, category = contributor(admin)
    return ana, curator(admin, "cora@icrisat.org", category), org, category


PLOTS_FILE: Mapping[str, bytes] = {"plots.csv": PLOTS}


def publish(team: Team, files: Mapping[str, bytes] = PLOTS_FILE, /, **metadata: object) -> str:
    """A new dataset of Ana's, COMPLETE but for `metadata`, holding `files`, submitted and
    published by Cora; returns its path."""
    ana, cora, org, category = team
    at = new_dataset(ana, org)
    draft = {**COMPLETE, "category_id": category, **metadata}
    assert ana.put(f"{at}/draft", json=draft).status_code == 200
    for name, content in files.items():
        assert ana.put(f"{at}/draft/files/{name}", content=content).status_code == 200
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)
    return at


def submitted(admin: TestClient) -> tuple[TestClient, TestClient, str, str]:
    """Ana's complete dataset, submitted to Cora, curator of its category."""
    ana, cora, org, category = team(admin)
    at = new_dataset(ana, org)
    assert move(ana, at, "submit") == 409  # incomplete
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category})
    ana.put(f"{at}/draft/files/yields.csv", content=PLOTS)
    assert cora.get(at).status_code == 404  # a draft is private
    assert move(ana, at, "submit") == 200
    return ana, cora, at, category


def published(admin: TestClient, level: str) -> tuple[TestClient, TestClient, str]:
    """Ana's dataset at `level`, holding plots.csv, published by Cora."""
    t = team(admin)
    return t[0], t[1], publish(t, access_level=level)


def audited(kind: str) -> list[dict[str, Any]]:
    """The data of every audit event of this type, oldest first."""
    query = text("SELECT data FROM audit_events WHERE type = :kind ORDER BY id")
    with engine().connect() as connection:
        return list(connection.execute(query, {"kind": kind}).scalars())
