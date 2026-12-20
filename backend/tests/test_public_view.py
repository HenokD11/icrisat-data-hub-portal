"""Journey (plans M2, M12): what reaches people with no account, and what bad input gets back.
Contact details need an account; text that would break the XML harvests is refused; a refusal
names the field but never repeats what was sent, which may be a password."""

from conftest import API, COMPLETE, contributor, new_client, new_dataset, published, signed_up
from fastapi.testclient import TestClient


def test_contact_details_need_an_account(admin: TestClient) -> None:
    _, _, at = published(admin, "open")
    anyone = new_client()
    assert anyone.get(at).json()["metadata"]["contact"] is None
    assert anyone.get(f"{API}/search").json()["hits"][0]["dataset"]["metadata"]["contact"] is None
    assert (
        signed_up(admin, "bo@uon.ac.ke").get(at).json()["metadata"]["contact"]
        == COMPLETE["contact"]
    )


def test_bad_input_is_refused_without_being_echoed(admin: TestClient) -> None:
    ana, org, category = contributor(admin)
    at = new_dataset(ana, org)
    tabbed = {**COMPLETE, "category_id": category, "title": "Yields\x0b2024"}
    assert ana.put(f"{at}/draft", json=tabbed).status_code == 422  # breaks OAI-PMH XML
    secret = "correct horse " * 40
    refused = new_client().post(
        f"{API}/auth/login", json={"email": "bo@uon.ac.ke", "password": secret}
    )
    assert refused.status_code == 422
    assert "horse" not in refused.text
    assert refused.json()["error"]["details"][0]["loc"] == ["body", "password"]
