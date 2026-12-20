"""Journey (plan M6): data registered by address. The checker refuses private addresses, the
record shows only name, kind and a one-word status; the address and the reason need data
access."""

import socket
from http.client import BadStatusLine
from urllib.parse import urlsplit

import pytest
from conftest import COMPLETE, move, new_dataset, signed_up, team
from fastapi.testclient import TestClient
from sqlalchemy import text

from hub import links
from hub.db import engine
from hub.links import check_all


def test_a_pointer_is_checked_reviewed_and_read_like_a_file(admin: TestClient) -> None:
    ana, cora, org, category = team(admin)
    at = new_dataset(ana, org)
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category, "access_level": "cgiar"})
    internal = {"kind": "api", "url": "http://127.0.0.1:5432/", "secret_env": "SOILS_TOKEN"}
    assert (
        ana.put(f"{at}/draft/links/bad", json={**internal, "secret_env": "x y"}).status_code == 422
    )
    record = ana.put(f"{at}/draft/links/Soils API", json=internal).json()
    assert record["links"] == [
        {"name": "Soils API", "kind": "api", "status": "refused"}  # a reason can hold the host
    ]
    why = "refused: not a public address"
    assert ana.get(f"{at}/links").json()[0]["status"] == why  # the owner sees why, to fix it
    assert record["missing"] == []  # a pointer stands in for a file
    secret = {"kind": "api", "url": "https://ana:pw@soils.example.org/"}
    assert ana.put(f"{at}/draft/links/bad", json=secret).status_code == 422  # use secret_env
    bucket = {"kind": "zarr", "url": "s3://bucket/rain.zarr"}
    assert ana.put(f"{at}/draft/links/Rain", json=bucket).json()["links"][0]["status"] == (
        "not checked"
    )
    assert ana.delete(f"{at}/draft/links/Rain").status_code == 204
    assert ana.delete(f"{at}/draft/links/Rain").status_code == 404

    assert move(ana, at, "submit") == 200
    assert move(cora, at, "publish") == 200
    assert check_all() >= 1  # the refused address is counted

    bo = signed_up(admin, "bo@uon.ac.ke")
    assert "url" not in str(bo.get(at).json()["links"])
    assert bo.get(f"{at}/links").status_code == 403
    [link] = cora.get(f"{at}/links").json()
    assert (link["url"], link["secret_env"], link["status"]) == (
        "http://127.0.0.1:5432/",
        "SOILS_TOKEN",
        why,
    )

    assert ana.post(f"{at}/versions").json()["links"][0]["name"] == "Soils API"  # carried over


NAMES = ("gone", "moved", "ok", "ssh")


def _published_in_two_versions(admin: TestClient) -> None:
    """Four pointers, checked as they are added, published and carried into version 1.1."""
    ana, cora, org, category = team(admin)
    at = new_dataset(ana, org)
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category})
    for name in NAMES:
        link = {"kind": "file", "url": f"http://1.1.1.1/{name}"}
        assert ana.put(f"{at}/draft/links/{name}", json=link).status_code == 200
    assert [x["status"] for x in ana.get(at).json()["links"]] == [
        "broken",
        "broken",
        "ok",
        "broken",
    ]
    statuses = [link["status"] for link in ana.get(f"{at}/links").json()]
    assert statuses[0::2] == ["broken: HTTP 404", "ok"]
    assert statuses[1::2] == ["broken: could not connect"] * 2  # never the raw error
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)
    assert ana.post(f"{at}/versions").status_code == 201


def test_the_daily_check_records_every_link_once_and_survives_bad_servers(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Replies stand in for the network; 1.1.1.1 is public and needs no DNS."""
    replies: dict[str, tuple[int, str | None]] = {
        "/ok": (200, None),
        "/gone": (404, None),
        "/moved": (302, "http://[::1"),  # a Location no URL parser accepts
    }
    asked: list[str] = []

    def status_of(url: str, _ip: str) -> tuple[int, str | None]:
        asked.append(url)
        if urlsplit(url).path == "/ssh":
            raise BadStatusLine("SSH-2.0-OpenSSH_9.6\r\n")  # not an HTTP server
        return replies[urlsplit(url).path]

    monkeypatch.setattr(links, "_status_of", status_of)
    _published_in_two_versions(admin)
    replies["/ok"], replies["/gone"] = (500, None), (200, None)
    with engine().begin() as connection:
        connection.execute(text("UPDATE dataset_links SET checked_at = now() - interval '1 day'"))
    asked.clear()
    assert check_all() == 6  # ok, moved and ssh, in both versions
    assert sorted(asked) == [f"http://1.1.1.1/{name}" for name in NAMES]  # each once
    query = (
        "SELECT DISTINCT name, status FROM dataset_links "
        "WHERE checked_at > now() - interval '1 minute'"
    )
    with engine().connect() as connection:
        rows: dict[str, str] = dict(connection.execute(text(query)).all())
    assert (len(rows), rows["ok"], rows["gone"]) == (4, "broken: HTTP 500", "ok")


def test_the_checker_connects_only_to_the_address_it_checked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """DNS rebinding: a name that is public when checked and private a moment later."""
    lookups = iter(["1.1.1.1", "127.0.0.1"])

    def resolve(*_: object, **__: object) -> list[tuple[object, ...]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (next(lookups, "127.0.0.1"), 0))]

    reached: list[str] = []

    def connect(address: tuple[str, int], *_: object, **__: object) -> socket.socket:
        reached.append(address[0])
        raise OSError("stopped here")

    monkeypatch.setattr(socket, "getaddrinfo", resolve)
    monkeypatch.setattr(socket, "create_connection", connect)
    assert links.check("http://rebind.example/data") == "broken: could not connect"
    assert reached == ["1.1.1.1"]  # never the name again, so never the second answer
