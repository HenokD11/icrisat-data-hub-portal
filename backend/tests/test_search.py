"""Journey (plan M7): search finds datasets by column name and through typos, narrows by
filters with counts, and never reveals a dataset, or a column, the caller may not see."""

from conftest import API, COMPLETE, new_dataset, publish, signed_up, team
from fastapi.testclient import TestClient

MILLET = {
    "title": "Pearl millet household survey",
    "description": "Household survey of pearl millet growers; yields < 2 t/ha & falling.",
    "access_level": "restricted",
    "licence": "CC-BY-NC-4.0",
    "countries": ["IN"],
}


def _catalogue(admin: TestClient) -> tuple[TestClient, TestClient]:
    """Sorghum (open), millet (restricted) and a groundnut draft; returns Bo and Cora."""
    ana, cora, org, category = setup = team(admin)
    publish(setup, {"data.csv": b"plot,grain_yield\n1,2.5\n"})
    publish(setup, {"data.csv": b"farmer_id,secret_income\n1,300\n"}, **MILLET)
    draft = new_dataset(ana, org)
    ana.put(
        f"{draft}/draft", json={**COMPLETE, "category_id": category, "title": "Groundnut draft"}
    )
    ana.put(f"{draft}/draft/files/data.csv", content=b"plot\n1\n")
    return signed_up(admin, "bo@uon.ac.ke"), cora


def test_search_finds_columns_typos_and_phrases(admin: TestClient) -> None:
    bo, _ = _catalogue(admin)
    found = bo.get(f"{API}/search", params={"q": "grain yield"}).json()
    assert [h["dataset"]["metadata"]["title"] for h in found["hits"]] == [COMPLETE["title"]]
    assert found["hits"][0]["matched"] == ["1 of 2 columns"]

    typo = bo.get(f"{API}/search", params={"q": "sorgum"}).json()
    assert (typo["did_you_mean"], typo["total"]) == ("sorghum", 1)

    [millet] = bo.get(f"{API}/search", params={"q": '"pearl millet" survey'}).json()["hits"]
    assert millet["matched"] == ["title", "description"]
    assert "<mark>survey</mark>" in millet["snippet"]
    assert "&lt; 2 t/ha &amp;" in millet["snippet"]  # escaped before marking
    assert bo.get(f"{API}/search", params={"q": '"((( -'}).status_code == 200


def test_search_hides_what_the_caller_may_not_see(admin: TestClient) -> None:
    bo, cora = _catalogue(admin)
    hidden = bo.get(f"{API}/search", params={"q": "secret_income"}).json()
    assert (hidden["total"], hidden["hits"]) == (0, [])  # a restricted dataset's columns
    assert "income" not in (hidden["did_you_mean"] or "")
    assert cora.get(f"{API}/search", params={"q": "secret_income"}).json()["total"] == 1
    draft = bo.get(f"{API}/search", params={"q": "groundnut"}).json()
    assert (draft["total"], draft["did_you_mean"]) == (0, None)
    assert all(counts == {} for counts in draft["facets"].values())

    browse = bo.get(f"{API}/search").json()
    assert browse["total"] == 2
    assert browse["facets"]["access"] == {"open": 1, "restricted": 1}
    assert browse["facets"]["country"] == {"ET": 1, "IN": 1}
    assert browse["facets"]["format"] == {"csv": 2}
    assert bo.get(f"{API}/search", params={"country": "in"}).json()["total"] == 1
    assert bo.get(f"{API}/search", params={"open_licence": True}).json()["total"] == 1
    assert bo.get(f"{API}/search", params={"access": "open", "year": 2025}).json()["total"] == 1
