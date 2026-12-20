"""Journey (plan M10): a repository harvests the hub over OAI-PMH 2.0. Every response is checked
against the protocol's XML schemas; only open, published datasets carry metadata, a withdrawn one
is reported as deleted, and long lists resume. The harvested lists go to tests/artifacts."""

from pathlib import Path
from xml.etree.ElementTree import Element, fromstring

import pytest
import xmlschema
from conftest import API, COMPLETE, move, new_dataset, publish, published, team
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import text

from hub import oai
from hub.db import engine

HERE = Path(__file__).parent
NS = {
    "o": "http://www.openarchives.org/OAI/2.0/",
    "dc": "http://purl.org/dc/elements/1.1/",
    "dim": "http://www.dspace.org/xmlns/dspace/dim",
}
SCHEMA = xmlschema.XMLSchema(
    HERE / "schemas" / "OAI-PMH.xsd",
    locations=[
        ("http://www.openarchives.org/OAI/2.0/oai_dc/", str(HERE / "schemas" / "oai_dc.xsd")),
        (NS["dim"], str(HERE / "schemas" / "dim.xsd")),
    ],
)


def _xml(response: Response, artifact: str = "") -> Element:
    assert response.headers["content-type"] == "text/xml; charset=utf-8"
    SCHEMA.validate(response.text)
    if artifact:
        (HERE / "artifacts").mkdir(exist_ok=True)
        (HERE / "artifacts" / artifact).write_text(response.text, encoding="utf-8")
    return fromstring(response.content)  # noqa: S314  # the hub's own, schema-checked response


def _harvest(client: TestClient, artifact: str = "", **args: str) -> Element:
    return _xml(client.get(f"{API}/oai", params=args), artifact)


def _error(client: TestClient, **args: str) -> str:
    error = _harvest(client, **args).find("o:error", NS)
    assert error is not None
    return error.attrib["code"]


def _datasets(admin: TestClient) -> tuple[TestClient, list[str]]:
    """Two open datasets and a restricted one, all published; returns Cora and their ids."""
    setup = team(admin)
    levels = ("open", "open", "restricted")
    return setup[1], [publish(setup, access_level=level).rsplit("/", 1)[1] for level in levels]


def test_a_repository_harvests_open_datasets(admin: TestClient) -> None:
    _, [first, second, restricted] = _datasets(admin)
    identify = _harvest(admin, verb="Identify")
    assert identify.findtext("o:Identify/o:deletedRecord", namespaces=NS) == "transient"
    formats = _harvest(admin, verb="ListMetadataFormats")
    assert [f.text for f in formats.iterfind(".//o:metadataPrefix", NS)] == ["oai_dc", "dim"]

    simple = _harvest(admin, "oai_dc.xml", verb="ListRecords", metadataPrefix="oai_dc")
    ids = [i.text or "" for i in simple.iterfind(".//o:header/o:identifier", NS)]
    assert ids == [f"oai:localhost:{first}", f"oai:localhost:{second}"]  # not the restricted one
    assert simple.findtext(".//dc:title", namespaces=NS) == COMPLETE["title"]
    assert simple.findtext(".//dc:coverage", namespaces=NS) == "Ethiopia"

    rich = _harvest(admin, "dim.xml", verb="GetRecord", metadataPrefix="dim", identifier=ids[0])
    cg = {
        (f.attrib["mdschema"], f.attrib["element"], f.attrib.get("qualifier")): f.text
        for f in rich.iterfind(".//dim:field", NS)
    }
    assert cg[("cg", "coverage", "iso3166-alpha2")] == "ET"
    assert cg[("dcterms", "license", None)] == "CC-BY-4.0"
    assert cg[("dcterms", "accessRights", None)] == "Open Access"
    assert cg[("cg", "creator", "identifier")] == "Ana Lemma: 0000-0002-1825-0097"
    hidden = f"oai:localhost:{restricted}"
    assert _error(admin, verb="GetRecord", metadataPrefix="dim", identifier=hidden) == (
        "idDoesNotExist"
    )
    endless = _harvest(admin, verb="ListIdentifiers", metadataPrefix="dim", until="9999-12-31")
    assert len(endless.findall(".//o:header", NS)) == 2
    posted = _xml(admin.post(f"{API}/oai", data={"verb": "Identify"}))
    assert posted.find("o:Identify", NS) is not None


def test_withdrawn_is_deleted_and_lists_resume(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    cora, [first, second, _] = _datasets(admin)
    assert move(cora, f"{API}/datasets/{first}", "withdraw", reason="Consent withdrawn") == 200
    monkeypatch.setattr(oai, "PAGE", 1)
    page = _harvest(admin, verb="ListIdentifiers", metadataPrefix="dim")
    assert page.findtext(".//o:identifier", namespaces=NS) == f"oai:localhost:{second}"
    token = page.findtext(".//o:resumptionToken", namespaces=NS)
    assert token
    last = _harvest(admin, verb="ListIdentifiers", resumptionToken=token)  # withdrawn last
    header = last.find(".//o:header", NS)
    assert header is not None and header.attrib == {"status": "deleted"}
    assert header.findtext("o:identifier", namespaces=NS) == f"oai:localhost:{first}"
    assert last.findtext(".//o:resumptionToken", namespaces=NS) == ""  # the list is complete


def test_datasets_of_pointers_alone_are_not_harvested(admin: TestClient) -> None:
    ana, cora, org, category = team(admin)
    at = new_dataset(ana, org)
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category, "access_level": "open"})
    ana.put(f"{at}/draft/links/Rain", json={"kind": "zarr", "url": "s3://bucket/rain.zarr"})
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)
    assert _error(admin, verb="ListRecords", metadataPrefix="dim") == "noRecordsMatch"
    assert at.rsplit("/", 1)[1] not in admin.get(f"{API}/dcat").text


def test_a_draft_edit_leaves_the_record_and_an_embargo_moves_it(admin: TestClient) -> None:
    ana, _, at = published(admin, "open")
    with engine().begin() as connection:  # released yesterday, so a change today would show
        connection.execute(
            text("UPDATE dataset_versions SET updated_at = now() - interval '1 day'")
        )

    def stamp() -> str | None:
        found = _harvest(admin, verb="ListIdentifiers", metadataPrefix="dim")
        return found.findtext(".//o:datestamp", namespaces=NS)

    released = stamp()
    assert ana.post(f"{at}/versions").status_code == 201
    assert ana.put(f"{at}/draft", json={**COMPLETE, "title": "Revised"}).status_code == 200
    assert stamp() == released
    embargo = {"until": "2027-06-30", "reason": "Paper under review"}
    assert ana.put(f"{at}/embargo", json=embargo).status_code == 200
    assert stamp() != released  # an incremental harvest sees the data held back


@pytest.mark.parametrize(
    ("args", "code"),
    [
        ({"verb": "Harvest"}, "badVerb"),
        ({"verb": "ListRecords"}, "badArgument"),
        ({"verb": "Identify", "metadataPrefix": "dim"}, "badArgument"),
        ({"verb": "ListRecords", "metadataPrefix": "marc"}, "cannotDisseminateFormat"),
        ({"verb": "ListRecords", "metadataPrefix": "dim", "set": "crops"}, "noSetHierarchy"),
        ({"verb": "ListRecords", "metadataPrefix": "dim", "from": "2999-01-01"}, "noRecordsMatch"),
        ({"verb": "ListRecords", "metadataPrefix": "dim", "from": "yesterday"}, "badArgument"),
        (
            {
                "verb": "ListRecords",
                "metadataPrefix": "dim",
                "from": "2026-01-01",
                "until": "2026-01-02T00:00:00Z",
            },
            "badArgument",
        ),
        ({"verb": "ListRecords", "resumptionToken": "forged"}, "badResumptionToken"),
        ({"verb": "GetRecord", "metadataPrefix": "dim", "identifier": "oai:x:1"}, "idDoesNotExist"),
    ],
)
def test_bad_requests_get_oai_errors(admin: TestClient, args: dict[str, str], code: str) -> None:
    assert _error(admin, **args) == code
