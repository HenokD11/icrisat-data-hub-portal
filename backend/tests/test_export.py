"""Journey (plan M10): a published dataset's metadata exports as schema.org JSON-LD and as
Croissant 1.1 with the responsible-AI fields, its record sets named as MCP names the tables; only
datasets anyone may read reach the sitemap.
The two files are written to tests/artifacts for CI to validate with mlcroissant."""

import hashlib
import json
from pathlib import Path

from conftest import (
    API,
    COMPLETE,
    contributor,
    new_client,
    new_dataset,
    publish,
    signed_up,
    team,
    xlsx,
)
from fastapi.testclient import TestClient

from hub.settings import settings

ARTIFACTS = Path(__file__).parent / "artifacts"
CSV = b"plot,yield\n1,2.5\n2,3.5\n"
SURVEY = xlsx({"farms": [["farm", "area"], ["A", 1.5]], "crops": [["crop"], ["sorghum"]]})
RAI = {
    "collection": "On-farm trials in the 2024 main season.",
    "limitations": "Two districts only.",
    "biases": "Farmers chose to take part.",
    "intended_uses": "Yield gap analysis.",
}


def _published(admin: TestClient) -> tuple[str, str]:
    """Ana's open and restricted datasets, published; returns their paths."""
    setup, files = team(admin), {"plots.csv": CSV, "survey.xlsx": SURVEY}
    open_at = publish(setup, files, **RAI, access_level="open")
    return open_at, publish(setup, files, **RAI, access_level="restricted")


def test_metadata_exports_as_json_ld_and_croissant(admin: TestClient) -> None:
    open_at, _ = _published(admin)
    anyone = new_client()
    page = anyone.get(f"{open_at}/jsonld")
    assert page.headers["content-type"].startswith("application/ld+json")
    ld = page.json()
    assert (ld["@type"], ld["name"]) == ("Dataset", COMPLETE["title"])
    assert ld["license"] == "https://spdx.org/licenses/CC-BY-4.0.html"
    assert ld["creator"][0]["sameAs"] == "https://orcid.org/0000-0002-1825-0097"
    assert (ld["temporalCoverage"], ld["spatialCoverage"][0]["name"]) == (
        "2024-06-01/2024-12-31",
        "Ethiopia",
    )
    download = ld["distribution"][0]
    assert anyone.get(download["contentUrl"].removeprefix(settings().public_url)).content == CSV

    croissant = anyone.get(f"{open_at}/croissant").json()
    assert croissant["conformsTo"] == "http://mlcommons.org/croissant/1.1"
    assert croissant["distribution"][0]["sha256"] == hashlib.sha256(CSV).hexdigest()
    table, farms, _ = croissant["recordSet"]  # the CSV, then each sheet via its Parquet copy
    assert [f["dataType"] for f in table["field"]] == ["sc:Integer", "sc:Float"]
    assert farms["@id"] == "survey__farms"
    assert farms["field"][1]["source"]["fileObject"] == {"@id": "survey.xlsx/0.parquet"}
    copy = next(o for o in croissant["distribution"] if o["@id"] == "survey.xlsx/0.parquet")
    parquet = anyone.get(copy["contentUrl"].removeprefix(settings().public_url)).content
    assert hashlib.sha256(parquet).hexdigest() == copy["sha256"]
    assert croissant["rai:dataLimitations"] == RAI["limitations"]
    ARTIFACTS.mkdir(exist_ok=True)
    for name, document in (("jsonld.json", ld), ("croissant.json", croissant)):
        (ARTIFACTS / name).write_text(json.dumps(document, indent=2), encoding="utf-8")


def test_only_what_a_caller_may_read_is_exported(admin: TestClient) -> None:
    open_at, restricted_at = _published(admin)
    anyone = new_client()
    assert anyone.get(f"{restricted_at}/jsonld").status_code == 404
    bo = signed_up(admin, "bo@uon.ac.ke")
    assert bo.get(f"{restricted_at}/jsonld").status_code == 200  # the record
    assert bo.get(f"{restricted_at}/croissant").status_code == 403  # names every column
    sitemap = anyone.get(f"{API}/sitemap.xml").text
    assert open_at.rsplit("/", 1)[1] in sitemap
    assert restricted_at.rsplit("/", 1)[1] not in sitemap


def test_croissant_names_record_sets_as_mcp_names_tables(admin: TestClient) -> None:
    """plots.csv and a one-sheet plots.xlsx: record sets plots and plots_2, as in MCP SQL."""
    ana, org, category = contributor(admin)
    at = new_dataset(ana, org)
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category})
    ana.put(f"{at}/draft/files/plots.csv", content=CSV)
    ana.put(f"{at}/draft/files/plots.xlsx", content=xlsx({"Plots": [["plot"], [1]]}))
    croissant = ana.get(f"{at}/croissant").json()
    assert [s["@id"] for s in croissant["recordSet"]] == ["plots", "plots_2"]
    assert croissant["recordSet"][1]["field"][0]["source"]["fileObject"] == {
        "@id": "plots.xlsx/0.parquet"
    }
