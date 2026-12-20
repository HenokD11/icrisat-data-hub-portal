"""Journey (plan M12): what running the hub needs. It refuses to start with settings that would
be wrong for good; a load balancer can ask if it is ready; bodies are bounded before they are
read; every response carries the protective headers and every failure the error envelope; and
the nightly sweep clears what nothing points at, leaving anything recent alone."""

import os
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from conftest import API, contributor, new_client, new_dataset, sign_in
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text

from hub import drafts, gates, search
from hub.app import app
from hub.db import engine
from hub.parquet import copy_path, stored
from hub.settings import Settings
from hub.sweep import sweep

OLD = time.time() - 2 * 24 * 3600


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("PUBLIC_URL", "http://hub.icrisat.org"),  # plain http beyond localhost
        ("ADMIN_EMAIL", "nobody"),
        ("FILES_DIR", "files"),  # relative: lost with the container
        ("DATABASE_URL", "postgresql+psycopg://hub:x@db.icrisat.org/hub"),  # no TLS
        (
            "DATABASE_URL",
            "postgresql+psycopg://hub:x@db.icrisat.org/hub?sslmode=require",
        ),  # unverified
        ("CLAMD_ADDRESS", None),  # no scanner and no explicit "off"
    ],
)
def test_settings_that_would_be_wrong_for_good_stop_the_start(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str | None
) -> None:
    if value is None:
        monkeypatch.delenv(name, raising=False)
    else:
        monkeypatch.setenv(name, value)
    with pytest.raises(ValidationError, match=name.lower()):
        Settings(_env_file=None)  # pyright: ignore[reportCallIssue]  # the environment alone


def test_a_remote_database_with_verified_tls_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    url = "postgresql+psycopg://hub:x@db.icrisat.org/hub?sslmode=verify-full"
    monkeypatch.setenv("DATABASE_URL", url)
    assert Settings().database_url == url  # pyright: ignore[reportCallIssue]


def _chunks() -> Iterator[bytes]:
    yield b'{"email": "bo@uon.ac.ke", '
    yield b'"password": "x"}'


def test_the_hub_answers_safely(monkeypatch: pytest.MonkeyPatch) -> None:
    anyone = new_client()
    ready = anyone.get(f"{API}/ready")
    assert (ready.status_code, ready.json()) == (200, {"status": "ready"})
    assert ready.headers["x-content-type-options"] == "nosniff"
    assert ready.headers["cache-control"] == "no-store"

    login = f"{API}/auth/login"
    huge = anyone.post(login, content=b"{" + b" " * 1024**2 + b"}")
    assert (huge.status_code, huge.json()["error"]["code"]) == (413, "too_large")
    assert anyone.post(login, content=_chunks()).status_code == 411

    def broken(*_: object) -> None:
        raise RuntimeError

    monkeypatch.setattr(search, "find", broken)
    failed = TestClient(app, raise_server_exceptions=False).get(f"{API}/search")
    assert (failed.status_code, failed.json()["error"]["code"]) == (500, "server_error")


def test_the_sweep_clears_what_nothing_points_at(admin: TestClient) -> None:
    ana, org, _ = contributor(admin)
    at = new_dataset(ana, org)
    first = ana.put(f"{at}/draft/files/a.csv", content=f"id\n{uuid4().int}\n".encode()).json()
    old = stored(first["files"][0]["sha256"])
    kept = ana.put(f"{at}/draft/files/a.csv", content=f"id\n{uuid4().int}\n".encode()).json()
    fresh = stored(kept["files"][0]["sha256"])
    junk = fresh.with_name(f"{fresh.name}.0.parquet.{uuid4().hex}.csv")
    junk.write_text("left by a failed copy")
    copies = (copy_path(old, 0), copy_path(fresh, 0))  # each table's Parquet copy
    for path in (old, junk, fresh, *copies):
        os.utime(path, (OLD, OLD))
    assert sweep() >= 3
    assert (old.exists(), junk.exists(), fresh.exists()) == (False, False, True)
    assert (copies[0].exists(), copies[1].exists()) == (False, True)
    assert ana.get(f"{at}/files/a.csv/content").status_code == 200

    with engine().begin() as connection:
        connection.execute(text("UPDATE sessions SET seen_at = now() - interval '2 days'"))
    sweep()
    with engine().connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM sessions")).scalar_one() == 0
    assert ana.get(f"{API}/auth/me").status_code == 401


def test_heavy_use_is_limited(admin: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """New datasets and upload bytes, per user per day. Searches without an account are limited
    per address at the reverse proxy: the API sees the portal's address, not the visitor's."""
    monkeypatch.setattr(drafts, "DATASETS_PER_DAY", 2)
    monkeypatch.setattr(gates, "UPLOAD_BYTES_PER_DAY", 60)
    ana, org, _ = contributor(admin)
    at, _ = new_dataset(ana, org), new_dataset(ana, org)
    third = ana.post(f"{API}/datasets", json={"organisation_id": org})
    assert (third.status_code, third.json()["error"]["code"]) == (429, "too_many_datasets")
    assert ana.put(f"{at}/draft/files/a.csv", content=b"plot,yield\n" + b"1,2.5\n" * 5).is_success
    over = ana.put(f"{at}/draft/files/b.csv", content=b"plot,yield\n9,9\n2,3\n3,4\n")  # 41 + 26
    assert (over.status_code, over.json()["error"]["code"]) == (429, "upload_quota")
    me = admin.get(f"{API}/auth/me").json()["id"]  # admins can do anything already, so no limit
    admin.patch(f"{API}/admin/users/{me}", json={"organisation_ids": [org]})
    assert all(
        admin.post(f"{API}/datasets", json={"organisation_id": org}).is_success for _ in "abc"
    )


def test_parallel_uploads_share_one_daily_limit(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two uploads at once, to two datasets, that fit the day's limit alone but not together."""
    monkeypatch.setattr(gates, "UPLOAD_BYTES_PER_DAY", 50)
    ana, org, _ = contributor(admin)
    paths = [new_dataset(ana, org), new_dataset(ana, org)]
    body = b"plot,yield\n" + b"1,2.5\n" * 5  # 41 bytes

    def upload(at: str) -> int:
        return sign_in("ana@icrisat.org").put(f"{at}/draft/files/a.csv", content=body).status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(upload, paths)) == [200, 429]
