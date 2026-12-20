"""Journeys: categories and curators, organisations and affiliations, and attempt limits."""

from conftest import API, PASSWORD, invite_and_activate, new_client, sign_in
from fastapi.testclient import TestClient

VALID_ROR = "0541a3n79"


def test_curators_lose_a_category_when_it_is_deactivated(admin: TestClient) -> None:
    soil = admin.post(f"{API}/admin/categories", json={"name": "Soil health"}).json()
    assert admin.post(f"{API}/admin/categories", json={"name": "soil HEALTH"}).status_code == 409
    user_id = invite_and_activate(admin, "cu@icrisat.org")
    curator = {"access": {"role": "curator", "category_ids": [soil["id"]]}}
    admin.patch(f"{API}/admin/users/{user_id}", json=curator)
    cu = sign_in("cu@icrisat.org")
    assert cu.get(f"{API}/auth/me").json()["access"]["category_ids"] == [soil["id"]]

    admin.patch(f"{API}/admin/categories/{soil['id']}", json={"active": False})
    assert cu.get(f"{API}/categories").json() == []
    assert [c["active"] for c in admin.get(f"{API}/categories").json()] == [False]
    assert admin.patch(f"{API}/admin/users/{user_id}", json=curator).status_code == 409

    admin.patch(f"{API}/admin/categories/{soil['id']}", json={"active": True})
    assert cu.get(f"{API}/auth/me").json()["access"]["category_ids"] == []  # nothing restored
    assert admin.patch(f"{API}/admin/users/{user_id}", json=curator).status_code == 200


def test_organisations_hold_domains_and_affiliations(admin: TestClient) -> None:
    body = {"name": "ICRISAT", "ror_id": VALID_ROR, "is_cgiar": True, "domains": ["CGIAR.org"]}
    org = admin.post(f"{API}/admin/organisations", json=body).json()
    assert org["domains"] == ["cgiar.org"]
    bad_ror = {"name": "Other", "ror_id": "0541a3n78"}
    assert admin.post(f"{API}/admin/organisations", json=bad_ror).status_code == 422
    shared = {"name": "Other centre", "domains": ["cgiar.org"]}  # a domain may be shared
    assert admin.post(f"{API}/admin/organisations", json=shared).status_code == 201
    assert admin.post(f"{API}/admin/organisations", json={"name": "icrisat"}).status_code == 409

    user_id = invite_and_activate(admin, "or@icrisat.org")
    admin.patch(f"{API}/admin/users/{user_id}", json={"organisation_ids": [org["id"]]})
    member = sign_in("or@icrisat.org")
    assert [o["name"] for o in member.get(f"{API}/auth/me").json()["organisations"]] == ["ICRISAT"]

    admin.patch(f"{API}/admin/organisations/{org['id']}", json={"active": False})
    assert member.get(f"{API}/auth/me").json()["organisations"] == []
    affiliate = {"organisation_ids": [org["id"]]}
    assert admin.patch(f"{API}/admin/users/{user_id}", json=affiliate).status_code == 409


def test_repeated_failures_are_refused_per_ip(admin: TestClient) -> None:
    invite_and_activate(admin, "rl@icrisat.org")
    guesser = new_client()
    wrong = {"email": "rl@icrisat.org", "password": "wrong password, long enough"}
    assert [guesser.post(f"{API}/auth/login", json=wrong).status_code for _ in range(6)] == [
        401
    ] * 5 + [429]
    right = {"email": "rl@icrisat.org", "password": PASSWORD}
    assert guesser.post(f"{API}/auth/login", json=right).status_code == 429
    assert new_client().post(f"{API}/auth/login", json=right).status_code == 200

    bad = {"token": "hub_inv_nope", "name": "X", "password": PASSWORD}
    codes = [guesser.post(f"{API}/auth/activate", json=bad).status_code for _ in range(11)]
    assert codes == [400] * 10 + [429]

    guesser.headers["authorization"] = "Bearer hub_pat_nope"
    codes = [guesser.get(f"{API}/auth/me").status_code for _ in range(31)]
    assert codes == [401] * 30 + [429]
