"""Journeys: a contributor registers a dataset, fills its draft and attaches its files."""

import hashlib

import pytest
from conftest import API, COMPLETE, contributor, new_dataset, signed_up, xlsx
from fastapi.testclient import TestClient

from hub import files
from hub.parquet import stored
from hub.settings import settings


def test_a_draft_is_filled_until_nothing_is_missing(admin: TestClient) -> None:
    ana, org, category = contributor(admin)
    dataset = ana.post(f"{API}/datasets", json={"organisation_id": org}).json()
    assert (dataset["version"], dataset["status"]) == ("1.0", "draft")
    assert "title" in dataset["missing"]
    draft = f"{API}/datasets/{dataset['id']}/draft"

    short = {"title": "Sorghum", "description": "Sorghum trial yields", "countries": ["et", "KE"]}
    partial = ana.put(draft, json=short).json()
    assert partial["metadata"]["countries"] == ["ET", "KE"]
    assert "title" not in partial["missing"]
    assert "description" in partial["missing"]  # saved, but too short to reuse the data

    complete = ana.put(draft, json={**COMPLETE, "category_id": category}).json()
    assert complete["missing"] == ["files"]  # metadata is complete; a file is still needed
    assert complete["metadata"]["place"]["kind"] == "bbox"
    assert ana.get(f"{API}/datasets").json()[0]["metadata"]["title"] == COMPLETE["title"]


def test_free_text_and_wrong_codes_are_refused(admin: TestClient) -> None:
    ana, org, category = contributor(admin)
    draft = f"{new_dataset(ana, org)}/draft"
    for bad in (
        {"countries": ["Ethiopia"]},
        {"countries": ["XX"]},
        {"languages": ["english"]},
        {"licence": "my own licence"},
        {"subjects": ["http://aims.fao.org/aos/agrovoc/c_7249"]},  # a name is required
        {"subjects": [{"uri": "sorghum", "label": "sorghum"}]},
        {"authors": [{"name": "A", "orcid": "0000-0002-1825-0098"}]},  # wrong check digit
        {"place": {"kind": "bbox", "west": 0, "south": 10, "east": 1, "north": 5}},
        {"personal_data": {"answer": "yes"}},  # consent scope required
        {"start_date": "2025-01-02", "end_date": "2025-01-01"},
        {"unknown_field": 1},
    ):
        assert ana.put(draft, json=bad).status_code == 422, bad
    admin.patch(f"{API}/admin/categories/{category}", json={"active": False})
    assert ana.put(draft, json={"category_id": category}).status_code == 409


def test_only_members_register_and_only_the_owner_sees_a_draft(admin: TestClient) -> None:
    ana, org, _ = contributor(admin)
    other = admin.post(f"{API}/admin/organisations", json={"name": "Elsewhere"}).json()["id"]
    assert ana.post(f"{API}/datasets", json={"organisation_id": other}).status_code == 409
    at = new_dataset(ana, org)

    bo = signed_up(admin, "bo@icrisat.org")
    assert bo.get(at).status_code == 404
    assert bo.put(f"{at}/draft", json={}).status_code == 404
    assert admin.get(at).status_code == 404  # drafts are private


def test_files_are_checked_stored_by_checksum_and_removed(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana, org, _ = contributor(admin)
    at = new_dataset(ana, org)
    url = f"{at}/draft/files"
    csv = b"plot,yield\n1,2.5\n"
    sha = hashlib.sha256(csv).hexdigest()

    uploaded = ana.put(f"{url}/yields 2024.csv", content=csv).json()
    assert uploaded["files"] == [{"name": "yields 2024.csv", "size": len(csv), "sha256": sha}]
    assert stored(sha).read_bytes() == csv
    replaced = ana.put(f"{url}/yields 2024.csv", content=csv + b"2,3.1\n").json()["files"]
    assert [f["size"] for f in replaced] == [len(csv) + 6]

    for name, body, status in (
        ("book.xlsx", csv, 415),  # not a zip
        ("table.csv", b"PK\x03\x04\x00binary", 415),
        ("empty.csv", b"", 400),
        ("run.exe", b"MZ", 422),
    ):
        assert ana.put(f"{url}/{name}", content=body).status_code == status, name
    book = xlsx({"Yields": [["plot", "yield"], [1, 2.5]]})
    assert ana.put(f"{url}/book.xlsx", content=book).status_code == 200
    monkeypatch.setattr(files, "MAX_BYTES", 10)
    big = ana.put(f"{url}/big.csv", content=b"x" * 11)
    assert (big.status_code, big.json()["error"]["code"]) == (413, "file_too_large")
    monkeypatch.setattr(files, "FILES_PER_VERSION", 2)
    third = ana.put(f"{url}/third.csv", content=b"plot\n3\n")  # counted after it is read
    assert (third.status_code, third.json()["error"]["code"]) == (409, "too_many_files")
    assert not list(settings().files_dir.glob("*.part"))

    assert signed_up(admin, "bo@icrisat.org").put(f"{url}/x.csv", content=csv).status_code == 404
    assert ana.delete(f"{url}/book.xlsx").status_code == 204
    assert ana.delete(f"{url}/book.xlsx").status_code == 404
    assert [f["name"] for f in ana.get(at).json()["files"]] == ["yields 2024.csv"]
