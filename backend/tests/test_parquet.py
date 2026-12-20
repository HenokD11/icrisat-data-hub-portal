"""Journey (plan M4): every table of an upload is also kept as typed Parquet next to the
original. A sheet downloads as Parquet with its profiled types, a cell that does not fit becomes
NULL, and a lost copy is made again when needed. The downloaded copy goes to tests/artifacts."""

import hashlib
from datetime import date
from pathlib import Path

import duckdb
from conftest import contributor, new_client, new_dataset, xlsx
from fastapi.testclient import TestClient

from hub.parquet import stored

PLOTS: list[list[object]] = [["plot", "yield"], *([i, i + 0.5] for i in range(1, 21)), [21, "n.a."]]
SURVEY = xlsx({"plots": PLOTS, "farms": [["farm"], ["A"]]})


def test_every_table_is_kept_as_typed_parquet(admin: TestClient) -> None:
    ana, org, _ = contributor(admin)
    at = new_dataset(ana, org)
    sha = ana.put(f"{at}/draft/files/survey.xlsx", content=SURVEY).json()["files"][0]["sha256"]
    original = stored(sha)
    assert sorted(p.name for p in original.parent.glob(f"{sha}.*")) == [
        f"{sha}.0.parquet",
        f"{sha}.1.parquet",
    ]

    plots = f"{at}/files/survey.xlsx/tables/0/parquet"
    response = ana.get(plots)
    assert response.headers["content-type"] == "application/vnd.apache.parquet"
    artifact = Path(__file__).parent / "artifacts" / "survey.plots.parquet"
    artifact.parent.mkdir(exist_ok=True)
    artifact.write_bytes(response.content)
    table = duckdb.read_parquet(str(artifact))
    assert [str(t) for t in table.types] == ["BIGINT", "DOUBLE"]
    assert table.fetchall()[-2:] == [(20, 20.5), (21, None)]  # "n.a." is not a number

    for copy in original.parent.glob(f"{sha}.*.parquet"):
        copy.unlink()  # as for a file stored before copies existed
    assert ana.get(plots).content == response.content
    assert ana.get(f"{at}/files/survey.xlsx/tables/2/parquet").status_code == 404
    assert new_client().get(plots).status_code == 404  # a draft is its owner's


def test_the_copy_keeps_only_what_the_profile_accepts(admin: TestClient) -> None:
    """Cells the profile counts as not fitting are NULL, not rounded or read another way."""
    ana, org, _ = contributor(admin)
    at = new_dataset(ana, org)
    good = [f"{i},{i}.5,2024-01-05,plot {i}" for i in range(100)]
    odd = ['2.5,nan,2024-1-5,"x\ry"', "+5,inf,20240105,b", "1e3,-1e3,,c", "1_000,1,,d"]
    body = "\n".join(["id,ID,day,note", *good, *odd]).encode()
    sha = hashlib.sha256(body).hexdigest()
    for stale in stored(sha).parent.glob(f"{sha}.*.parquet"):
        stale.unlink()  # from an earlier run: copies are made once per stored file
    assert ana.put(f"{at}/draft/files/odd.csv", content=body).status_code == 200
    [table] = ana.get(f"{at}/files/odd.csv").json()["tables"]
    assert [c["not_type"] for c in table["columns"]] == [4, 2, 1, 0]

    copy = ana.get(f"{at}/files/odd.csv/tables/0/parquet").content
    artifact = Path(__file__).parent / "artifacts" / "odd.parquet"
    artifact.parent.mkdir(exist_ok=True)
    artifact.write_bytes(copy)
    parquet = duckdb.read_parquet(str(artifact))
    assert parquet.columns == ["id", "ID_2", "day", "note"]
    assert parquet.fetchall()[-4:] == [
        (None, None, None, "x\ry"),  # a lone carriage return stays in its cell
        (None, None, date(2024, 1, 5), "b"),
        (None, -1000.0, None, "c"),
        (None, 1.0, None, "d"),
    ]
