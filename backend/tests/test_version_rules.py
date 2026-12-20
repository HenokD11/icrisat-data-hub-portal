"""Journey (plan M5): a new version is never less restricted than the last unless a curator
approves, and anyone who may see two versions can compare them."""

from conftest import COMPLETE, audited, move, published, signed_up
from fastapi.testclient import TestClient


def test_opening_a_restricted_dataset_needs_a_curators_approval(admin: TestClient) -> None:
    ana, cora, at = published(admin, "restricted")
    category = ana.get(at).json()["metadata"]["category_id"]
    assert ana.post(f"{at}/versions").status_code == 201
    opened = {**COMPLETE, "category_id": category, "access_level": "open", "title": "Yields"}
    ana.put(f"{at}/draft", json=opened)
    ana.put(f"{at}/draft/files/rainfall.csv", content=b"day,mm\n1,4.2\n")
    assert move(ana, at, "submit") == 200

    diff = cora.get(f"{at}/diff", params={"before": "1.0", "after": "2.0"}).json()
    assert diff["looser_access"] is True
    assert {c["field"]: (c["before"], c["after"]) for c in diff["metadata"]} == {
        "access_level": ("restricted", "open"),
        "title": (COMPLETE["title"], "Yields"),
    }
    assert diff["files"] == {"added": ["rainfall.csv"], "removed": [], "changed": []}

    assert cora.post(f"{at}/status", json={"action": "publish"}).status_code == 409
    approved = {"action": "publish", "approve_looser_access": True}
    assert cora.post(f"{at}/status", json=approved).status_code == 200
    approval = audited("access_loosened")[-1]
    assert (approval["before"], approval["after"]) == ("restricted", "open")


def test_tightening_needs_no_approval_and_drafts_stay_private(admin: TestClient) -> None:
    ana, cora, at = published(admin, "open")
    category = ana.get(at).json()["metadata"]["category_id"]
    assert ana.post(f"{at}/versions").status_code == 201
    closed = {**COMPLETE, "category_id": category, "access_level": "restricted"}
    ana.put(f"{at}/draft", json=closed)

    bo = signed_up(admin, "bo@uon.ac.ke")
    assert bo.get(f"{at}/diff", params={"before": "1.0", "after": "1.1"}).status_code == 404
    assert ana.get(f"{at}/diff", params={"before": "1.0", "after": "9.9"}).status_code == 404
    assert move(ana, at, "submit") == 200
    assert move(cora, at, "publish") == 200  # more restricted: no approval asked
