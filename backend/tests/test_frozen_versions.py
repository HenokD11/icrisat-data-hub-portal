"""Journey (plans M3, M5): once a version leaves its owner's hands nothing brings back an earlier
one. Withdrawing takes down every published version, whatever state a newer draft is in; a
later, more restricted release hides the earlier open one's data from people without access
(its record stays citable); and an
upload that finishes after the version was submitted is refused."""

from pathlib import Path

import pytest
from conftest import API, COMPLETE, PLOTS, move, new_client, published, signed_up
from fastapi.testclient import TestClient
from sqlalchemy import text

from hub import files
from hub.db import engine
from hub.describe import TableOut


def _hidden_from_anyone(at: str) -> None:
    anyone = new_client()
    for path in (at, f"{at}/files/plots.csv/content"):
        assert anyone.get(path).status_code == 404, path
    assert at.rsplit("/", 1)[1] not in anyone.get(f"{API}/sitemap.xml").text


def test_withdrawing_takes_down_every_published_version(admin: TestClient) -> None:
    ana, cora, at = published(admin, "open")
    assert ana.post(f"{at}/versions").status_code == 201
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)  # 1.1
    assert ana.post(f"{at}/versions").status_code == 201
    assert move(ana, at, "submit") == 200
    assert move(cora, at, "return", reason="Check the units") == 200  # 1.2, with Ana again

    assert move(cora, at, "withdraw", reason="Consent withdrawn") == 200
    anyone = new_client()  # the notice, never the files
    notice = anyone.get(at).json()
    assert (notice["status"], notice["version"], notice["metadata"].get("contact")) == (
        "withdrawn",
        "1.1",
        None,
    )
    assert (notice["owner_id"], notice["files"][0]["sha256"]) == (None, None)
    assert anyone.get(f"{at}/files/plots.csv/content").status_code == 403
    assert at.rsplit("/", 1)[1] not in anyone.get(f"{API}/sitemap.xml").text
    bo = signed_up(admin, "bo@uon.ac.ke")
    assert [bo.get(f"{at}/versions/{n}").json()["status"] for n in ("1.0", "1.1")] == [
        "withdrawn",
        "withdrawn",
    ]
    assert bo.get(f"{at}/files/plots.csv/content").status_code == 403


def test_a_more_restricted_release_hides_the_earlier_open_one(admin: TestClient) -> None:
    ana, cora, at = published(admin, "open")
    category = ana.get(at).json()["metadata"]["category_id"]
    assert ana.post(f"{at}/versions").status_code == 201
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category, "access_level": "restricted"})
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)
    _hidden_from_anyone(at)
    bo = signed_up(admin, "bo@uon.ac.ke")
    old = {"version": "1.0"}  # still published and open, but 1.1 restricted it
    for caller in (bo, new_client()):
        assert caller.get(f"{at}/files/plots.csv/content", params=old).status_code == 403
        assert caller.get(f"{at}/files/plots.csv/tables/0/preview", params=old).status_code == 403
    record = bo.get(at)  # names and sizes, never a hash or an address to the files
    assert [f["sha256"] for f in record.json()["files"]] == [None]
    assert 'rel="item"' not in record.headers["link"]
    assert "contentUrl" not in bo.get(f"{at}/jsonld").text
    assert "SHA-256" not in bo.get(at, headers={"Accept": "text/markdown"}).text
    cited = bo.get(f"{at}/versions/1.0").json()  # the record stays citable
    assert (cited["can_download"], cited["can_see_columns"]) == (False, False)
    assert ana.get(f"{at}/files/plots.csv/content", params=old).status_code == 200


def test_an_earlier_release_stays_downloadable_by_its_number(admin: TestClient) -> None:
    ana, cora, at = published(admin, "open")
    assert ana.post(f"{at}/versions").status_code == 201
    assert ana.put(f"{at}/draft/files/plots.csv", content=b"plot,yield\n1,3.0\n").is_success
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)  # 1.1, still open
    bo = signed_up(admin, "bo@uon.ac.ke")
    url = f"{at}/files/plots.csv/content"
    assert bo.get(url).content == b"plot,yield\n1,3.0\n"
    assert bo.get(url, params={"version": "1.0"}).content == PLOTS  # as cited
    preview = bo.get(f"{at}/files/plots.csv/tables/0/preview", params={"version": "1.0"})
    assert preview.json()["rows"] == [[1, 2.5]]
    assert bo.get(url, params={"version": "9.9"}).status_code == 404
    assert bo.get(url, params={"version": "1"}).status_code == 422


def test_an_upload_that_ends_after_submission_is_refused(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana, cora, at = published(admin, "open")
    assert ana.post(f"{at}/versions").status_code == 201
    read = files.describe

    def submitted_meanwhile(path: Path, kind: str, terminag: Path | None) -> list[TableOut]:
        # a submit lands while the bytes arrive
        with engine().begin() as connection:
            update = "UPDATE dataset_versions SET status = 'submitted' WHERE status = 'draft'"
            connection.execute(text(update))
        return read(path, kind, terminag)

    monkeypatch.setattr(files, "describe", submitted_meanwhile)
    late = ana.put(f"{at}/draft/files/late.csv", content=b"plot,yield\n1,9.9\n")
    assert (late.status_code, late.json()["error"]["code"]) == (409, "not_editable")
    assert move(cora, at, "publish") == 200
    assert [f["name"] for f in new_client().get(at).json()["files"]] == ["plots.csv"]
