"""Journeys (plan M5): a second version is reviewed and published while version 1 stays
readable and citable; a file change makes a major version, a metadata change a minor one."""

from conftest import API, COMPLETE, PLOTS, move, signed_up, submitted
from fastapi.testclient import TestClient


def test_a_second_version_is_published_while_the_first_stays_citable(admin: TestClient) -> None:
    ana, cora, at, category = submitted(admin)
    assert move(cora, at, "publish") == 200
    bo = signed_up(admin, "bo@icrisat.org")
    first = bo.get(at).json()
    assert first["version"] == "1.0"
    assert first["citation"] == (
        "Ana Lemma (2025). Sorghum yield trials, Ethiopia 2024. Version 1.0. ICRISAT. "
        f"http://localhost:8000{at.removeprefix(API)}/versions/1.0"
    )

    draft = ana.post(f"{at}/versions").json()
    assert (draft["version"], draft["status"], draft["files"]) == ("1.1", "draft", first["files"])
    assert ana.post(f"{at}/versions").status_code == 409  # one open version at a time
    assert bo.get(at).json()["version"] == "1.0"  # readers keep the published version
    assert bo.get(f"{at}/versions/1.1").status_code == 404
    renamed = {**COMPLETE, "category_id": category, "title": "Sorghum yields, 2024-25"}
    assert ana.put(f"{at}/draft", json=renamed).json()["version"] == "1.1"
    added = ana.put(f"{at}/draft/files/rainfall.csv", content=b"day,mm\n1,4.2\n").json()
    assert added["version"] == "2.0"  # a file change is a major version

    assert move(ana, at, "submit") == 200
    assert move(cora, at, "publish") == 200
    latest = bo.get(at).json()
    assert (latest["version"], latest["released"]) == ("2.0", ["2.0", "1.0"])
    old = bo.get(f"{at}/versions/1.0").json()
    assert (old["metadata"]["title"], old["citation"]) == (
        first["metadata"]["title"],
        first["citation"],
    )


def test_a_metadata_only_change_is_a_minor_version(admin: TestClient) -> None:
    ana, cora, at, category = submitted(admin)
    assert move(cora, at, "publish") == 200
    assert ana.post(f"{at}/versions").status_code == 201
    fixed = {
        **COMPLETE,
        "category_id": category,
        "description": "Corrected plot sizes: yields recomputed per hectare for every plot.",
    }
    ana.put(f"{at}/draft", json=fixed)
    again = ana.put(f"{at}/draft/files/yields.csv", content=PLOTS).json()
    assert again["version"] == "1.1"  # the same bytes again are no file change
    assert move(ana, at, "submit") == 200
    assert cora.get(at).json()["version"] == "1.1"  # reviewers see the submitted version
    assert move(cora, at, "publish") == 200
    assert ana.get(at).json()["released"] == ["1.1", "1.0"]
