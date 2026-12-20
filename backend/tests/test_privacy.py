"""Journey (plan M4): the quality report flags personal data for a person to review. A survey with
names, phone numbers, emails and GPS points is flagged without returning a raw value; an
anonymised table flags only the rows in groups smaller than k = 5; a plain trial table gets no
privacy finding. Both reports are written to tests/artifacts."""

import json
from pathlib import Path
from typing import Any

from conftest import COMPLETE, contributor, new_dataset, xlsx
from fastapi.testclient import TestClient

ARTIFACTS = Path(__file__).parent / "artifacts"
PRIVACY = {
    "personal_column",
    "phone_numbers",
    "email_addresses",
    "precise_coordinates",
    "small_groups",
}
PHONES = [f"+2519112{i:02d}78" for i in range(12)]  # written as numbers, still found
EMAILS = [f"farmer{i}@example.org" for i in range(12)]


def _survey() -> bytes:
    lines = ["Farmer Name,mobile,contact,village,sex,lat,lon"] + [
        f"Abebe {i},{PHONES[i]},{EMAILS[i]},Bako,{'FM'[i % 2]},9.{i:02d}125,38.{i:02d}571"
        for i in range(12)
    ]
    return "\n".join(lines).encode()


def _households() -> bytes:
    """Anonymised: no names or phones, but 3 rows form a group under k = 5; and a plain table."""
    rows: list[list[object]] = [
        ["village", "sex", "age_group", "yield"],
        *(["Bako", sex, "30-39", 2.5] for sex in "FM" for _ in range(10)),
        *(["Gute", "F", "40-49", 3.1] for _ in range(3)),
    ]
    return xlsx({"Households": rows, "Plots": [["plot", "yield"], [1, 2.5], [2, 3.0]]})


def _findings(table: dict[str, Any]) -> dict[tuple[str, str | None], tuple[int, list[str]]]:
    return {
        (f["check"], f["column"]): (f["count"], f["examples"])
        for f in table["findings"]
        if f["check"] in PRIVACY
    }


def test_personal_data_is_flagged_for_review_never_shown(admin: TestClient) -> None:
    ana, org, category = contributor(admin)
    at = new_dataset(ana, org)
    ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category})
    ana.put(f"{at}/draft/files/survey.csv", content=_survey())
    survey = ana.get(f"{at}/files/survey.csv/quality").json()
    found = _findings(survey["tables"][0])
    phones, emails = (
        found.pop(("phone_numbers", "mobile")),
        found.pop(("email_addresses", "contact")),
    )
    assert phones[0] == emails[0] == 12
    assert len(phones[1]) == 3
    assert all(e.startswith("+2519…") and e.endswith("…78") for e in phones[1])
    assert all(e.startswith("f…@") and e.endswith("@example.org") for e in emails[1])
    assert found == {
        ("personal_column", "Farmer Name"): (1, []),
        ("personal_column", "mobile"): (1, []),
        ("precise_coordinates", "lat"): (12, []),
        ("precise_coordinates", "lon"): (12, []),
        ("small_groups", None): (12, ["Farmer Name", "mobile", "contact", "village", "sex"]),
    }
    text = json.dumps(survey, ensure_ascii=False)
    assert not any(value in text for value in [*PHONES, *EMAILS, "Abebe"])

    ana.put(f"{at}/draft/files/households.xlsx", content=_households())
    report = ana.get(f"{at}/files/households.xlsx/quality").json()
    grouped, plots = report["tables"]
    assert _findings(grouped) == {("small_groups", None): (3, ["village", "sex", "age_group"])}
    assert _findings(plots) == {}

    ARTIFACTS.mkdir(exist_ok=True)
    reports = json.dumps({"survey.csv": survey, "households.xlsx": report}, indent=2)
    (ARTIFACTS / "privacy.json").write_text(reports, encoding="utf-8")
