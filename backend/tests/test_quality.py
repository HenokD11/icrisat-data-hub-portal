"""Journey (plan M4): a curator reads a quality report for each table before publishing. A messy
trial file shows every check; the report is written to tests/artifacts. Excel sheets and Word
tables are checked the same way. The same table saved as CSV in one dataset and as Excel in
another is recognised as the same table. While every query slot is taken, the report waits, then
answers busy."""

import io
import json
import zipfile
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from conftest import COMPLETE, contributor, new_client, new_dataset, xlsx
from fastapi.testclient import TestClient

from hub import query

ARTIFACTS = Path(__file__).parent / "artifacts"
CHANGES = {
    3: {1: "sorghum "},  # a spelling variant
    4: {2: "12 kg"},  # a unit inside a number
    5: {3: "1850-01-01"},  # an implausible date
    6: {4: "91"},  # an impossible latitude
    7: {4: "20.0"},  # north of the stated bounding box
}


def _messy() -> bytes:
    rows = [
        [str(i), "Sorghum", f"{2 + i / 10:g}", f"2024-06-{i % 28 + 1:02d}", f"9.{i}", "38.7", "x"]
        for i in range(1, 31)
    ]
    for number, change in CHANGES.items():
        for index, value in change.items():
            rows[number - 1][index] = value
    rows += [rows[0], ["Mean", "", "3.0", "", "", "", ""]]  # a repeated row, a summary row
    lines = [
        "plot,variety,yield,planted,lat,lon,",
        *(",".join(r) for r in rows),
    ]  # one blank header
    return "\n".join(lines).encode()


def _draft(ana: TestClient, org: str, category: str) -> str:
    at = new_dataset(ana, org)
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category})
    return at


def test_a_quality_report_flags_what_a_curator_should_check(admin: TestClient) -> None:
    ana, org, category = contributor(admin)
    at = _draft(ana, org, category)
    ana.put(f"{at}/draft/files/trial.csv", content=_messy())
    report = ana.get(f"{at}/files/trial.csv/quality").json()
    [table] = report["tables"]
    assert (table["rows"], table["complete_rows"]) == (32, 30)
    found = {(f["check"], f["column"]): (f["count"], f["examples"]) for f in table["findings"]}
    assert found == {
        ("duplicate_rows", None): (1, []),
        ("summary_rows", None): (1, []),
        ("not_type", "plot"): (1, ["Mean"]),
        ("not_type", "yield"): (1, ["12 kg"]),
        ("units_in_numbers", "yield"): (1, []),
        ("spelling_variants", "variety"): (2, []),
        ("empty", "variety"): (1, []),
        ("empty", "planted"): (1, []),
        ("empty", "lat"): (1, []),
        ("empty", "lon"): (1, []),
        ("empty", "column_7"): (1, []),
        ("blank_header", "column_7"): (1, []),
        ("implausible_dates", "planted"): (1, ["1850-01-01"]),
        ("impossible_coordinates", "lat"): (1, ["91.0"]),
        ("outside_coverage", "lat"): (1, ["20.0"]),
    }
    ARTIFACTS.mkdir(exist_ok=True)
    (ARTIFACTS / "quality.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    assert new_client().get(f"{at}/files/trial.csv/quality").status_code == 404  # a draft


def test_the_same_table_in_another_format_is_recognised(admin: TestClient) -> None:
    ana, org, category = contributor(admin)
    first, second = _draft(ana, org, category), _draft(ana, org, category)
    ana.put(f"{first}/draft/files/plots.csv", content=b"plot,yield\n2,3\n1,2.5\n")
    book = xlsx({"Plots": [["plot", "yield"], [1, 2.5], [2, 3.0]]})  # rows in another order
    copies = ana.put(f"{second}/draft/files/plots.xlsx", content=book).json()["copies"]
    assert [d["dataset_id"] for d in copies["datasets"]] == [first.rsplit("/", 1)[1]]
    other = xlsx({"Plots": [["plot", "yield"], [1, 2.5], [2, 3.1]]})
    assert ana.put(f"{second}/draft/files/other.xlsx", content=other).json()["copies"] == {
        "datasets": [],
        "elsewhere": False,
    }


def _docx(rows: list[list[str]]) -> bytes:
    """A Word document holding one table."""
    cell = "<w:tc><w:p><w:r><w:t>{}</w:t></w:r></w:p></w:tc>"
    body = "".join("<w:tr>" + "".join(cell.format(c) for c in r) + "</w:tr>" for r in rows)
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        document = f"<w:document {ns}><w:body><w:tbl>{body}</w:tbl></w:body></w:document>"
        archive.writestr("word/document.xml", document)
    return out.getvalue()


def _found(report: dict[str, Any]) -> list[dict[tuple[str, str | None], tuple[int, list[str]]]]:
    return [
        {(f["check"], f["column"]): (f["count"], f["examples"]) for f in table["findings"]}
        for table in report["tables"]
    ]


def test_excel_sheets_and_word_tables_get_the_same_checks(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana, org, category = contributor(admin)
    at = _draft(ana, org, category)
    trials: list[list[object]] = [["plot", "planted"], [1, date(2024, 6, 1)], [2, date(2090, 1, 1)]]
    sites: list[list[object]] = [["site", "lat", "lon"], ["Bako", 9.1, 38.7], ["Far", 95.0, 38.7]]
    book = xlsx({"Trials": [*trials, trials[1]], "Sites": sites})  # a repeated row
    ana.put(f"{at}/draft/files/trial.xlsx", content=book)
    codes = [["code", "meaning"], ["1", "rainfed"], ["1", "rainfed"], ["2", ""]]
    ana.put(f"{at}/draft/files/codes.docx", content=_docx(codes))
    assert _found(ana.get(f"{at}/files/trial.xlsx/quality").json()) == [
        {("duplicate_rows", None): (1, []), ("implausible_dates", "planted"): (1, ["2090-01-01"])},
        {("impossible_coordinates", "lat"): (1, ["95.0"])},
    ]
    word = ana.get(f"{at}/files/codes.docx/quality").json()
    assert word["tables"][0]["complete_rows"] == 2
    assert _found(word) == [{("duplicate_rows", None): (1, []), ("empty", "meaning"): (1, [])}]

    monkeypatch.setattr(query, "SECONDS", 0.1)
    held = [query.SLOTS.acquire(timeout=5) for _ in range(2)]
    try:
        busy = ana.get(f"{at}/files/codes.docx/quality")
    finally:
        for _ in held:
            query.SLOTS.release()
    assert (busy.status_code, busy.json()["error"]["code"]) == (503, "busy")
