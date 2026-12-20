"""Journey (plan section 5, principle 1): finding data needs no account. Anyone searches, reads
and downloads open data; a stale cookie reads as no account; a bad token and writes do not."""

from conftest import API, PLOTS, new_client, published
from fastapi.testclient import TestClient


def test_open_data_needs_no_account(admin: TestClient) -> None:
    _, _, at = published(admin, "open")
    anyone = new_client()
    assert anyone.get(f"{API}/search").json()["total"] == 1
    assert anyone.get(at).json()["status"] == "published"
    assert anyone.get(f"{at}/files/plots.csv/content").content == PLOTS
    assert anyone.get(f"{at}/versions/1.0").status_code == 200
    assert [o["name"] for o in anyone.get(f"{API}/organisations").json()] == ["ICRISAT"]
    assert [c["name"] for c in anyone.get(f"{API}/categories").json()] == ["Crops"]

    anyone.cookies.set("__Host-hub_session", "expired-or-forged")
    assert anyone.get(at).status_code == 200  # a stale cookie reads as no account
    assert anyone.get(at, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert anyone.post(f"{API}/datasets", json={}).status_code == 401
    assert anyone.get(f"{API}/datasets").status_code == 401  # "my datasets" needs an account
    assert anyone.post(f"{at}/access-requests", json={}).status_code == 401
