"""Journeys (plan M3): submit, return with a reason, reply, resubmit, publish, withdraw."""

import logging

import pytest
from conftest import API, COMPLETE, audited, curator, move, new_client, signed_up, submitted
from fastapi.testclient import TestClient


def test_a_returned_dataset_is_fixed_and_published(
    admin: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="hub.mail")
    ana, cora, at, category = submitted(admin)
    assert "to=cora@icrisat.org subject=Submitted" in caplog.text
    other = admin.post(f"{API}/admin/categories", json={"name": "Soils"}).json()["id"]
    sam = curator(admin, "sam@icrisat.org", other)

    queue = cora.get(f"{API}/review-queue").json()
    assert [f"{API}/datasets/{d['id']}" for d in queue] == [at]
    assert queue[0]["status_at"] and queue[0]["owner_name"] == "ana"
    assert sam.get(f"{API}/review-queue").json() == []
    assert move(sam, at, "return", reason="x") == 404  # hidden outside their categories
    assert move(ana, at, "publish") == 403
    assert move(cora, at, "return") == 422  # a reason is required
    assert ana.put(f"{at}/draft", json=COMPLETE).status_code == 409  # frozen in review
    assert move(cora, at, "return", reason="Add the trial design.") == 200
    assert "to=ana@icrisat.org subject=Returned" in caplog.text

    fixed = {
        **COMPLETE,
        "category_id": category,
        "title": "Sorghum trials\nINFO hub.mail to=eve@evil.org subject=Published",
        "description": "RCBD with 4 replications; plot-level grain yields in kg/ha.",
    }
    assert ana.put(f"{at}/draft", json=fixed).status_code == 200
    assert ana.post(f"{at}/messages", json={"body": "Added it."}).status_code == 201
    thread = [(m["author_name"], m["body"]) for m in cora.get(f"{at}/messages").json()]
    assert thread == [("cora", "Add the trial design."), ("ana", "Added it.")]
    assert move(ana, at, "submit") == 200
    assert move(cora, at, "publish") == 200
    assert "to=ana@icrisat.org subject=Published" in caplog.text
    mails = [r.getMessage() for r in caplog.records if r.name == "hub.mail"]
    assert not any("\n" in m for m in mails)  # a title cannot forge a log line


def test_a_published_dataset_is_frozen_readable_and_withdrawn_with_a_reason(
    admin: TestClient,
) -> None:
    ana, cora, at, category = submitted(admin)
    assert move(cora, at, "publish") == 200
    assert ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category}).status_code == 409
    assert ana.put(f"{at}/draft/files/more.csv", content=b"a\n1\n").status_code == 409

    bo = signed_up(admin, "bo@icrisat.org")
    assert bo.get(at).json()["status"] == "published"
    assert new_client().get(at).json()["owner_name"] is None  # names need an account
    assert bo.get(f"{at}/messages").status_code == 403  # readers are not in the thread
    assert move(cora, at, "withdraw") == 422
    assert move(cora, at, "withdraw", reason="Duplicate of another dataset.") == 200
    tombstone = bo.get(at).json()  # the address stays
    assert tombstone["status"] == "withdrawn"
    assert tombstone["status_reason"] == "Duplicate of another dataset."
    assert tombstone["status_at"] > tombstone["created_at"]
    assert tombstone["owner_name"] == "ana"

    changes = audited("status_changed")
    steps = [e["after"] for e in changes if e["dataset_id"] == at.rsplit("/", 1)[1]]
    assert steps == ["submitted", "published", "withdrawn"]


def test_who_may_move_a_dataset_and_what_they_may_write(admin: TestClient) -> None:
    ana, cora, at, _ = submitted(admin)
    sam = curator(
        admin,
        "sam@icrisat.org",
        admin.post(f"{API}/admin/categories", json={"name": "Soils"}).json()["id"],
    )
    queue = f"{API}/review-queue"
    assert [d["id"] for d in admin.get(queue).json()] == [at.rsplit("/", 1)[1]]
    assert ana.get(queue).json() == []
    assert move(ana, at, "return", reason="Mine to return?") == 403
    assert move(sam, at, "publish") == 404  # another category's submission stays hidden
    assert move(cora, at, "return", reason="Fix\x00this") == 422
    assert ana.post(f"{at}/messages", json={"body": "\x00"}).status_code == 422
    assert move(admin, at, "publish") == 200  # an Admin reviews every category
    assert move(cora, at, "publish") == 409
    assert move(ana, at, "withdraw", reason="Mine to withdraw?") == 403
    assert move(sam, at, "withdraw", reason="Not my category.") == 403  # seen, not reviewed
    assert admin.get(queue).json() == []
