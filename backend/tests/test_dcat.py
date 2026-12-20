"""Journey (plan M10): a data portal reads the hub's DCAT 3 catalogue. It lists the datasets
anyone may read, with every released version linked, place and time coverage, and files with
size and SHA-256. The catalogue goes to tests/artifacts for CI to check against DCAT-AP 3."""

import hashlib
import json
from pathlib import Path

from conftest import API, COMPLETE, move, published
from fastapi.testclient import TestClient

FIXED = "Corrected plot sizes: yields recomputed per hectare for every plot."


def _released_twice(admin: TestClient) -> str:
    """Ana's open dataset at 1.0 and 1.1, and a draft of hers; returns the dataset's path."""
    ana, cora, at = published(admin, "open")
    assert ana.post(f"{at}/versions").status_code == 201
    category = ana.get(at).json()["metadata"]["category_id"]
    fixed = {**COMPLETE, "category_id": category, "description": FIXED}
    ana.put(f"{at}/draft", json=fixed)
    assert move(ana, at, "submit") == 200
    assert move(cora, at, "publish") == 200
    hidden = ana.post(
        f"{API}/datasets", json={"organisation_id": ana.get(at).json()["organisation_id"]}
    )
    assert hidden.status_code == 201  # a draft: never in the catalogue
    return at


def test_the_catalogue_lists_open_datasets_with_their_versions(admin: TestClient) -> None:
    at = _released_twice(admin)
    response = admin.get(f"{API}/dcat")
    assert response.headers["content-type"] == "application/ld+json"
    catalogue = response.json()
    [dataset] = catalogue["dcat:dataset"]
    page = f"http://localhost:8000/datasets/{at.rsplit('/', 1)[1]}"
    assert (dataset["@id"], dataset["dct:description"]) == (page, FIXED)
    assert dataset["dcat:version"] == "1.1"
    old, new = dataset["dcat:hasVersion"]
    assert (old["@id"], old["dct:description"]) == (f"{page}/versions/1.0", COMPLETE["description"])
    assert new["dcat:previousVersion"] == {"@id": old["@id"]}
    assert dataset["dct:temporal"]["dcat:startDate"] == "2024-06-01"
    assert dataset["dct:spatial"][0]["@id"].endswith("/country/ETH")
    [file] = dataset["dcat:distribution"]
    checksum = file["spdx:checksum"]["spdx:checksumValue"]["@value"]
    assert checksum == hashlib.sha256(b"plot,yield\n1,2.5\n").hexdigest()
    artifacts = Path(__file__).parent / "artifacts"
    artifacts.mkdir(exist_ok=True)
    (artifacts / "dcat.jsonld").write_text(json.dumps(catalogue, indent=2), encoding="utf-8")
