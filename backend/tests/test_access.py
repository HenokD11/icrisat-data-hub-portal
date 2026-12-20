"""The permission matrix (plan M2): every caller, signed in or not, x access level x
(record, data)."""

from conftest import (
    API,
    contributor,
    curator,
    invite_and_activate,
    new_client,
    new_dataset,
    publish,
    sign_in,
    team,
)
from fastapi.testclient import TestClient

EVERYONE = {"owner", "curator", "other_curator", "admin", "colleague", "cgiar", "outsider"}
ANYONE = EVERYONE | {"anonymous"}  # no account: published open data only
REVIEW = {"owner", "curator", "admin"}  # always have access
DATA = {
    "open": ANYONE,
    "cgiar": REVIEW | {"colleague", "cgiar"},
    "organisation": REVIEW | {"colleague"},
    "restricted": REVIEW,
    "personal": REVIEW | {"colleague"},  # organisation-level, with personal data
}
RECORD = dict.fromkeys(DATA, EVERYONE) | {"open": ANYONE, "personal": DATA["personal"]}
SAMPLES = DATA | {"personal": REVIEW}  # a personal-data dataset's profiles hold samples


def _member(admin: TestClient, email: str, organisation: str) -> TestClient:
    user_id = invite_and_activate(admin, email)
    admin.patch(f"{API}/admin/users/{user_id}", json={"organisation_ids": [organisation]})
    return sign_in(email)


def _organisation(admin: TestClient, name: str, *, cgiar: bool) -> str:
    body = {"name": name, "is_cgiar": cgiar}
    return admin.post(f"{API}/admin/organisations", json=body).json()["id"]


def test_every_caller_sees_what_the_access_level_allows(admin: TestClient) -> None:
    ana, cora, icrisat, _ = setup = team(admin)
    admin.patch(f"{API}/admin/organisations/{icrisat}", json={"is_cgiar": True})
    callers = {
        "owner": ana,
        "curator": cora,
        "other_curator": curator(
            admin,
            "sam@icrisat.org",
            admin.post(f"{API}/admin/categories", json={"name": "Soils"}).json()["id"],
        ),
        "admin": admin,
        "colleague": _member(admin, "col@icrisat.org", icrisat),
        "cgiar": _member(admin, "cg@cimmyt.org", _organisation(admin, "CIMMYT", cgiar=True)),
        "outsider": _member(admin, "out@uon.ac.ke", _organisation(admin, "UoN", cgiar=False)),
        "anonymous": new_client(),
    }
    personal = {
        "access_level": "organisation",
        "personal_data": {"answer": "yes", "consent_scope": "Research only"},
    }
    levels = {level: {"access_level": level} for level in DATA} | {"personal": personal}
    at = {level: publish(setup, **metadata) for level, metadata in levels.items()}

    seen = {
        (level, name): (
            client.get(at[level]).status_code,
            client.get(f"{at[level]}/files/plots.csv").status_code,
        )
        for level in DATA
        for name, client in callers.items()
    }
    expected = {
        (level, name): (
            200 if name in RECORD[level] else 404,
            200 if name in SAMPLES[level] else 403 if name in RECORD[level] else 404,
        )
        for level in DATA
        for name in callers
    }
    assert seen == expected

    listed = {name: client.get(f"{API}/search").json()["total"] for name, client in callers.items()}
    assert listed == {name: sum(name in RECORD[level] for level in DATA) for name in callers}


def test_a_personal_data_dataset_can_never_be_open(admin: TestClient) -> None:
    ana, org, _ = contributor(admin)
    body = {"access_level": "open", "personal_data": {"answer": "yes", "consent_scope": "x"}}
    assert ana.put(f"{new_dataset(ana, org)}/draft", json=body).status_code == 422
