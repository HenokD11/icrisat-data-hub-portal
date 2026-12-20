"""Journeys (portal pickers): AGROVOC subjects come from FAO's search and terminag variables
from the server's copy; a dictionary's standard name must be a terminag variable."""

import io
import json
from pathlib import Path
from urllib.error import URLError

import pytest
from conftest import API, contributor, new_client, new_dataset
from fastapi.testclient import TestClient

from hub import vocab
from hub.settings import settings

MAIZE = "http://aims.fao.org/aos/agrovoc/c_12332"
TERMINAG = (
    "name,type,unit,vocabulary,multiple_allowed,valid_min,valid_max,description,notes,obo\n"
    "yield,numeric,kg/ha,,no,0,150000,Biomass of the harvested part per ha,,AGRO_00000176\n"
    "plant_density,numeric,1/ha,,no,0,,Plants per hectare,,\n"
)


def test_agrovoc_concepts_come_from_fao_and_only_concepts_get_through(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked: list[str] = []
    hits = [
        {"uri": MAIZE, "prefLabel": "maize", "altLabel": "corn"},
        {"uri": "javascript:alert(1)", "prefLabel": "trap"},
        {"uri": "http://aims.fao.org/aos/agrovoc/c_8", "prefLabel": None},
    ]

    def fao(url: str, timeout: float) -> io.BytesIO:
        asked.append(f"{url} {timeout}")
        return io.BytesIO(json.dumps({"results": hits}).encode())

    monkeypatch.setattr(vocab, "urlopen", fao)
    url = f"{API}/vocab/agrovoc"
    assert admin.get(url, params={"q": "Corn"}).json() == [
        {"uri": MAIZE, "label": "maize", "also": "corn"}
    ]
    admin.get(url, params={"q": "corn "})  # the same words: no second question to FAO
    assert len(asked) == 1 and "query=corn%2A" in asked[0] and "lang=en" in asked[0]
    assert asked[0].endswith(f" {vocab.SECONDS}")  # FAO never holds a request open
    assert new_client().get(url, params={"q": "corn"}).status_code == 401
    assert admin.get(url, params={"q": "c"}).status_code == 422

    def down(*_: object, **__: object) -> io.BytesIO:
        raise URLError("unreachable")

    monkeypatch.setattr(vocab, "urlopen", down)
    gone = admin.get(url, params={"q": "sorghum"})
    assert (gone.status_code, gone.json()["error"]["code"]) == (503, "vocabulary_unavailable")


def test_terminag_names_are_searched_and_required_in_the_dictionary(
    admin: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ana, org, _ = contributor(admin)
    url = f"{API}/vocab/terminag"
    assert ana.get(url, params={"q": "yield"}).status_code == 503  # no terminag on this server
    (tmp_path / "variables_crop.csv").write_text(TERMINAG, encoding="utf-8")
    monkeypatch.setattr(settings(), "terminag_dir", tmp_path)
    found = ana.get(url, params={"q": "per"}).json()  # in both descriptions
    assert [t["name"] for t in found] == ["plant_density", "yield"]
    assert ana.get(url, params={"q": "plant density"}).json()[0]["unit"] == "1/ha"

    at = new_dataset(ana, org)
    assert ana.put(f"{at}/draft/files/plots.csv", content=b"plot,harvest\n1,2.5\n").is_success
    fields = ana.get(f"{at}/files/plots.csv").json()["tables"][0]["table_schema"]["fields"]
    schema = f"{at}/draft/files/plots.csv/tables/0/schema"
    invented = [fields[0], {**fields[1], "standard_name": "harvest_weight"}]
    refused = ana.put(schema, json={"fields": invented})
    assert refused.json()["error"]["code"] == "unknown_standard_name"
    known = [fields[0], {**fields[1], "standard_name": "yield"}]
    assert ana.put(schema, json={"fields": known}).status_code == 200
