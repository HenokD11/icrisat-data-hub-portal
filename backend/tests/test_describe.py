"""Journeys (plan M4): an upload is read, every column profiled, and a data dictionary drafted."""

import io
import re
import zipfile
from pathlib import Path

import pytest
from conftest import contributor, new_dataset, signed_up, xlsx
from fastapi.testclient import TestClient

from hub.settings import settings

TERMINAG = (
    "name,type,unit,vocabulary,multiple_allowed,valid_min,valid_max,description,notes,obo\n"
    "yield,numeric,kg/ha,,no,0,150000,Biomass of the harvested part per ha,,AGRO_00000176\n"
)


def _zip(files: dict[str, str]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name, text in files.items():
            archive.writestr(name, text)
    return out.getvalue()


def _docx(rows: list[list[str]]) -> bytes:
    """A Word document holding one table, or none when `rows` is empty."""
    cell = "<w:tc><w:p><w:r><w:t>{}</w:t></w:r></w:p></w:tc>"
    body = "".join("<w:tr>" + "".join(cell.format(c) for c in r) + "</w:tr>" for r in rows)
    table = f"<w:tbl>{body}</w:tbl>" if rows else ""
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    return _zip({"word/document.xml": f"<w:document {ns}><w:body>{table}</w:body></w:document>"})


def _claims_every_cell(book: bytes) -> bytes:
    """The workbook with its first sheet claiming A1:XFD1048576, as a crafted file can."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(book)) as source, zipfile.ZipFile(out, "w") as target:
        for item in source.infolist():
            data = source.read(item)
            if item.filename == "xl/worksheets/sheet1.xml":
                data = re.sub(rb'<dimension ref="[^"]*"', b'<dimension ref="A1:XFD1048576"', data)
            target.writestr(item, data)
    return out.getvalue()


def _huge_document() -> bytes:
    """A small upload whose text unpacks to just over 20 MB."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("word/document.xml", "a" * (20 * 1024**2 + 1))
    return out.getvalue()


def _draft(admin: TestClient) -> tuple[TestClient, str]:
    ana, org, _ = contributor(admin)
    return ana, new_dataset(ana, org)


def test_a_csv_is_profiled_with_carob_suggestions(
    admin: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "variables_crop.csv").write_text(TERMINAG, encoding="utf-8")
    monkeypatch.setattr(settings(), "terminag_dir", tmp_path)
    ana, at = _draft(admin)
    lines = ["plot,Yield (kg/ha),planted,variety"]
    lines += [f"{i},{1000 + i},2024-06-{i:02d},ICSV {i % 3}" for i in range(1, 21)]
    lines += ["21,n.a.,2024-06-21,ICSV 1", "22,-5,,ICSV 2"]
    upload = ana.put(f"{at}/draft/files/trial.csv", content="\n".join(lines).encode())
    assert upload.status_code == 200, upload.text

    table = ana.get(f"{at}/files/trial.csv").json()["tables"][0]
    plot, crop_yield, planted, variety = table["columns"]
    assert (table["name"], table["rows"]) == ("trial", 22)  # not the temporary file's name
    assert [c["type"] for c in table["columns"]] == ["integer", "integer", "date", "string"]
    assert (crop_yield["not_type"], crop_yield["out_of_range"]) == (1, 1)  # "n.a." and -5
    assert (planted["empty"], planted["stats"]["max"]) == (1, "2024-06-21")
    assert sum(plot["stats"]["histogram"]) == 22
    assert variety["stats"]["top"][0] == ["ICSV 1", 8]
    suggested = table["table_schema"]["fields"][1]
    assert (suggested["standard_name"], suggested["unit"]) == ("yield", "kg/ha")
    assert suggested["rdfType"] == "http://purl.obolibrary.org/obo/AGRO_00000176"
    assert signed_up(admin, "bo@icrisat.org").get(f"{at}/files/trial.csv").status_code == 404


def test_the_owner_edits_the_dictionary_but_not_names_or_types(admin: TestClient) -> None:
    ana, at = _draft(admin)
    ana.put(f"{at}/draft/files/trial.csv", content=b"plot,variety\n1,ICSV 1\n")
    fields = ana.get(f"{at}/files/trial.csv").json()["tables"][0]["table_schema"]["fields"]
    url = f"{at}/draft/files/trial.csv/tables/0/schema"

    described = [fields[0], {**fields[1], "title": "Variety", "description": "Released name"}]
    assert ana.put(url, json={"fields": described}).status_code == 200
    saved = ana.get(f"{at}/files/trial.csv").json()["tables"][0]["table_schema"]["fields"]
    assert saved[1]["description"] == "Released name"
    for bad in ({"title": "Variety\x00"}, {"unit": "u" * 301}, {"rdfType": "javascript:alert(1)"}):
        assert ana.put(url, json={"fields": [fields[0], {**fields[1], **bad}]}).status_code == 422
    assert (
        ana.put(url, json={"fields": [{**fields[0], "name": "id"}, fields[1]]}).status_code == 422
    )
    assert (
        ana.put(url, json={"fields": [{**fields[0], "type": "string"}, fields[1]]}).status_code
        == 422
    )
    assert ana.put(url.replace("/0/", "/3/"), json={"fields": fields}).status_code == 404


def test_excel_sheets_and_word_tables_are_read_and_unreadable_files_refused(
    admin: TestClient,
) -> None:
    ana, at = _draft(admin)
    sheets: dict[str, list[list[object]]] = {
        "Yields": [["plot", "yield"], [1, 2.5], [2, 3.0]],
        "Sites": [["site"], ["Wudil"]],
    }
    assert ana.put(f"{at}/draft/files/trial.xlsx", content=xlsx(sheets)).status_code == 200
    tables = ana.get(f"{at}/files/trial.xlsx").json()["tables"]
    assert [(t["name"], t["rows"]) for t in tables] == [("Yields", 2), ("Sites", 1)]
    assert [c["type"] for c in tables[0]["columns"]] == ["integer", "number"]
    crafted = _claims_every_cell(xlsx({"Yields": sheets["Yields"]}))
    assert ana.put(f"{at}/draft/files/crafted.xlsx", content=crafted).status_code == 200
    [table] = ana.get(f"{at}/files/crafted.xlsx").json()["tables"]
    assert (table["rows"], len(table["columns"])) == (2, 2)  # not 16,384 empty columns

    assert ana.put(f"{at}/draft/files/protocol.docx", content=_docx([])).status_code == 200
    codes = _docx([["code", "meaning"], ["1", "rainfed"]])
    assert ana.put(f"{at}/draft/files/codes.docx", content=codes).status_code == 200
    word = ana.get(f"{at}/files/codes.docx").json()["tables"]
    assert [(t["name"], [c["name"] for c in t["columns"]]) for t in word] == [
        ("Table 1", ["code", "meaning"])
    ]

    for name, body, reason in (
        ("blank.csv", b"\n\n", "no table"),
        ("macro.xlsx", _zip({"xl/vbaProject.bin": "x"}), "macros"),
        ("fake.xlsx", _zip({"notes.txt": "x"}), "not an Excel workbook"),
        ("fake.docx", _zip({"notes.txt": "x"}), "not a Word document"),
        ("broken.xlsx", b"PK\x03\x04broken", "damaged"),
        ("huge.docx", _huge_document(), "over 20 MB"),
    ):
        refused = ana.put(f"{at}/draft/files/{name}", content=body)
        assert (refused.status_code, reason in refused.json()["error"]["details"]) == (422, True)
    stored = [f["name"] for f in ana.get(at).json()["files"]]
    assert stored == [
        "codes.docx",
        "crafted.xlsx",
        "protocol.docx",
        "trial.xlsx",
    ]  # refused files are not kept


def _straddling() -> bytes:
    """Over 1 MB of Telugu text whose millionth byte falls inside a character."""
    rows = "".join(f"{i},ఆ\n" for i in range(100_000, 200_000))  # 11 bytes a row
    body = f"plotid,village\n{rows}".encode()
    assert 0x80 <= body[1_000_000] < 0xC0  # a continuation byte
    return body


def test_awkward_csvs_are_read_or_refused_with_a_reason(admin: TestClient) -> None:
    ana, at = _draft(admin)
    assert ana.put(f"{at}/draft/files/villages.csv", content=_straddling()).status_code == 200
    [table] = ana.get(f"{at}/files/villages.csv").json()["tables"]
    assert (table["rows"], table["columns"][1]["stats"]["top"][0]) == (100_000, ["ఆ", 100_000])

    codes = b"village,plot\n0012,1\n0345,2\n12345678901234567890,3\n"
    assert ana.put(f"{at}/draft/files/codes.csv", content=codes).status_code == 200
    [table] = ana.get(f"{at}/files/codes.csv").json()["tables"]
    assert [c["type"] for c in table["columns"]] == ["string", "integer"]  # codes keep zeros

    stray = ana.put(f"{at}/draft/files/stray.csv", content=b'plot,note\n1,"oops\n2,fine\n')
    assert (stray.status_code, "stray quote" in stray.json()["error"]["details"]) == (422, True)


def test_headers_are_named_as_duckdb_reads_them_and_long_values_cut(admin: TestClient) -> None:
    ana, at = _draft(admin)
    long = "x" * 1_000
    header = "Plot,plot,ID,id," + "n" * 400  # a name is cut to 300 characters
    lines = [header, *(f"{i},{i},{i},{long},1" for i in range(20)), f"20,20,{long},y,1"]
    upload = ana.put(f"{at}/draft/files/plots.csv", content="\n".join(lines).encode())
    assert upload.status_code == 200
    [table] = ana.get(f"{at}/files/plots.csv").json()["tables"]
    names = [c["name"] for c in table["columns"]]
    assert names == ["Plot", "plot_2", "ID", "id_2", "n" * 300]  # DuckDB ignores case
    ident, notes = table["columns"][2:4]
    assert (ident["odd"], notes["stats"]["top"][0]) == ([long[:200]], [long[:200], 20])
    repeated = ana.put(f"{at}/draft/files/repeated.csv", content=("a," * 1_999 + "a").encode())
    assert repeated.status_code == 200  # 2,000 columns all named "a" are named at once
    wide = ana.put(f"{at}/draft/files/wide.csv", content=("a," * 2_000 + "a").encode())
    assert (wide.status_code, "2,000 columns" in wide.json()["error"]["details"]) == (422, True)


def _cell(text: str, span: int = 1) -> str:
    grid = f'<w:tcPr><w:gridSpan w:val="{span}"/></w:tcPr>' if span > 1 else ""
    return f"<w:tc>{grid}<w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc>"


def _merged_docx() -> bytes:
    """A table whose header cell "yield" spans two columns, and a table inside a cell."""
    nested = "<w:tbl><w:tr>" + _cell("a") + _cell("b") + "</w:tr></w:tbl>"
    header = _cell("plot") + _cell("yield", span=2) + _cell("note")
    row = _cell("1") + _cell("2.5") + _cell("3.1") + f"<w:tc>{nested}<w:p/></w:tc>"
    body = f"<w:tbl><w:tr>{header}</w:tr><w:tr>{row}</w:tr></w:tbl>"
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    return _zip({"word/document.xml": f"<w:document {ns}><w:body>{body}</w:body></w:document>"})


def test_sheets_and_word_tables_give_the_columns_people_see(admin: TestClient) -> None:
    ana, at = _draft(admin)
    # Cells holding a space or an empty formula result, past the data, add no column or row.
    sheet: list[list[object]] = [["plot", "yield", " "], [1, 2.5, " "], [2, 3], [None, None, " "]]
    ana.put(f"{at}/draft/files/yields.xlsx", content=xlsx({"Yields": sheet}))
    ana.put(f"{at}/draft/files/yields.csv", content=b"plot,yield\n1,2.5\n2,3\n")
    [book] = ana.get(f"{at}/files/yields.xlsx").json()["tables"]
    [text] = ana.get(f"{at}/files/yields.csv").json()["tables"]
    assert (book["rows"], [c["name"] for c in book["columns"]]) == (2, ["plot", "yield"])
    assert book["fingerprint"] == text["fingerprint"]

    assert ana.put(f"{at}/draft/files/merged.docx", content=_merged_docx()).status_code == 200
    outer, inner = ana.get(f"{at}/files/merged.docx").json()["tables"]
    assert [(c["name"], c["type"]) for c in outer["columns"]] == [
        ("plot", "integer"),
        ("yield", "number"),
        ("yield_2", "number"),
        ("note", "string"),
    ]  # the merged header covers two columns; the nested table is a table of its own
    assert [c["name"] for c in inner["columns"]] == ["a", "b"]
