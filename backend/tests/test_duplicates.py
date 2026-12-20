"""Journey: the hub spots a file it already holds by its bytes, whatever its name. The same bytes
twice in one draft are refused; the same bytes in another dataset are reported, naming only the
datasets the uploader may see."""

from conftest import API, COMPLETE, PLOTS, invite_and_activate, new_dataset, published, sign_in
from fastapi.testclient import TestClient

PRIVATE = b"farmer,phone\nA,0700\n"


def test_duplicates_are_refused_in_a_draft_and_reported_across_datasets(
    admin: TestClient,
) -> None:
    ana, _, published_at = published(admin, "open")
    [org] = admin.get(f"{API}/organisations").json()
    ana_draft = new_dataset(ana, org["id"])
    assert ana.put(f"{ana_draft}/draft/files/contacts.csv", content=PRIVATE).status_code == 200

    bo_id = invite_and_activate(admin, "bo@icrisat.org")
    admin.patch(f"{API}/admin/users/{bo_id}", json={"organisation_ids": [org["id"]]})
    bo = sign_in("bo@icrisat.org")
    bo_draft = new_dataset(bo, org["id"])
    files = f"{bo_draft}/draft/files"

    first = bo.put(f"{files}/yields.csv", content=PLOTS)
    assert first.status_code == 200
    assert first.json()["copies"] == {
        "datasets": [{"dataset_id": published_at.rsplit("/", 1)[1], "title": COMPLETE["title"]}],
        "elsewhere": False,
    }
    renamed = bo.put(f"{files}/yields-copy.csv", content=PLOTS)
    assert renamed.status_code == 409
    assert renamed.json()["error"] == {
        "code": "duplicate_file",
        "details": {"same_as": "yields.csv"},
    }
    assert bo.put(f"{files}/yields.csv", content=PLOTS).status_code == 200  # same name: no change

    hidden = bo.put(f"{files}/contacts.csv", content=PRIVATE).json()["copies"]
    assert hidden == {"datasets": [], "elsewhere": True}  # Ana's draft is not named
    detail = bo.get(f"{bo_draft}/files/contacts.csv").json()
    assert detail["copies"] == hidden
