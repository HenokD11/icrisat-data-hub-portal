"""Journey (plan M6): files download through the access rule, with the licence linked, byte
ranges for remote readers, one audit event per download, and nothing from a withdrawn version."""

from pathlib import Path

import pytest
from conftest import API, PLOTS, audited, move, new_client, published, signed_up
from fastapi.testclient import TestClient
from sqlalchemy.pool import QueuePool

from hub import files
from hub.db import engine
from hub.query import QueryOut, head


def test_a_published_file_downloads_and_a_withdrawn_one_does_not(admin: TestClient) -> None:
    ana, cora, at = published(admin, "open")
    bo = signed_up(admin, "bo@uon.ac.ke")
    url = f"{at}/files/plots.csv/content"
    before = len(audited("file_downloaded"))

    record = bo.get(at).json()
    assert (record["can_download"], record["can_see_columns"]) == (True, True)
    whole = bo.get(url)
    assert (whole.status_code, whole.content) == (200, PLOTS)
    assert 'filename="plots.csv"' in whole.headers["content-disposition"]
    assert whole.headers["link"] == '<https://spdx.org/licenses/CC-BY-4.0.html>; rel="license"'
    part = bo.get(url, headers={"range": "bytes=5-9"})
    assert (part.status_code, part.content) == (206, PLOTS[5:10])
    # a remote reader's later ranges are not new downloads
    assert len(audited("file_downloaded")) == before + 1
    for whole_file in ("bytes=-999", "Bytes=0-", "bytes=1-,0-0"):
        bo.get(url, headers={"range": whole_file})
    bo.get(url, headers={"range": "bytes=5-", "if-range": "stale"})  # served whole
    assert len(audited("file_downloaded")) == before + 5

    preview = f"{at}/files/plots.csv/tables/0/preview"
    assert bo.get(preview).json() == {
        "columns": ["plot", "yield"],
        "rows": [[1, 2.5]],
        "truncated": False,
    }
    assert bo.get(f"{at}/files/plots.csv/tables/1/preview").status_code == 404

    assert move(cora, at, "withdraw", reason="Superseded.") == 200
    assert bo.get(at).status_code == 200  # the record stays as a tombstone
    assert bo.get(url).status_code == bo.get(preview).status_code == 403  # the data does not
    assert ana.get(url).status_code == 200


def test_restricted_and_hidden_files_do_not_download(admin: TestClient) -> None:
    _, _, at = published(admin, "restricted")
    bo = signed_up(admin, "bo@uon.ac.ke")
    assert bo.get(f"{at}/files/plots.csv/content").status_code == 403
    record = bo.get(at).json()
    assert (record["can_download"], record["can_see_columns"]) == (False, False)
    assert bo.get(f"{at}/files/missing.csv/content").status_code == 403
    hidden = f"{API}/datasets/00000000-0000-0000-0000-000000000000/files/plots.csv/content"
    assert bo.get(hidden).status_code == 404


def test_a_preview_holds_no_database_connection_while_duckdb_reads(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, at = published(admin, "open")
    held: list[int] = []

    def counted(copy: Path, rows: int) -> QueryOut:
        pool = engine().pool
        assert isinstance(pool, QueuePool)
        held.append(pool.checkedout())
        return head(copy, rows)

    monkeypatch.setattr(files, "head", counted)
    assert new_client().get(f"{at}/files/plots.csv/tables/0/preview").status_code == 200
    assert held == [0]
