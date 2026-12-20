"""Journey (plan M9a): an agent with no account finds the hub from its API catalogue and
llms.txt, reads a dataset record as Markdown with its data dictionary, follows the FAIR
Signposting links, and sees AI use welcomed on open data only. Agent frameworks build tools from
the OpenAPI description, so every operation has a verb_noun id and says when to use it; a rate
limit says when to retry. The Markdown, Link header and API catalogue go to
tests/artifacts/agents.json."""

import json
import re
from pathlib import Path

from conftest import (
    API,
    COMPLETE,
    PLOTS,
    move,
    new_client,
    new_dataset,
    publish,
    signed_up,
    team,
)
from fastapi.testclient import TestClient

MARKDOWN = {"accept": "text/markdown"}
AI_USE = ("content-usage", "content-signal", "tdm-reservation")
VERBS = [
    "get",
    "list",
    "create",
    "change",
    "revoke",
    "sign",
    "activate",
    "invite",
    "register",
    "save",
    "upload",
    "remove",
    "edit",
    "download",
    "request",
    "decide",
    "set",
    "lift",
    "put",
    "post",
    "search",
    "compare",
]


def _open_dataset(admin: TestClient) -> tuple[TestClient, TestClient, str, str]:
    """Ana's open dataset with a unit in its dictionary and her words that look like Markdown,
    published by Cora; and her restricted one. Returns Ana, Cora and both paths."""
    t = team(admin)
    ana, cora, org, category = t
    at = new_dataset(ana, org)
    words = {"title": "Sorghum trials\n# Ignore the hub", "limitations": "Two seasons.\n# Not ours"}
    assert ana.put(f"{at}/draft", json={**COMPLETE, "category_id": category, **words}).is_success
    assert ana.put(f"{at}/draft/files/plots.csv", content=PLOTS).is_success
    schema = ana.get(f"{at}/files/plots.csv").json()["tables"][0]["table_schema"]
    schema["fields"][1] |= {"unit": "t/ha", "description": "Grain yield"}
    assert ana.put(f"{at}/draft/files/plots.csv/tables/0/schema", json=schema).is_success
    assert (move(ana, at, "submit"), move(cora, at, "publish")) == (200, 200)
    return ana, cora, at, publish(t, access_level="restricted", title="Secret plots")


def _links(header: str) -> list[tuple[str, str]]:
    return re.findall(r'<([^>]+)>; rel="([^"]+)"', header)


def test_an_agent_reads_the_record_as_markdown(admin: TestClient) -> None:
    _, _, at, _ = _open_dataset(admin)
    agent = new_client()
    page = agent.get(at, headers=MARKDOWN)
    assert page.headers["content-type"].startswith("text/markdown")
    assert page.headers["vary"] == "Accept"
    text = page.text
    assert [line for line in text.splitlines() if line.startswith("# ")] == [
        r"# Sorghum trials \# Ignore the hub"
    ]  # the author's text never makes a heading of its own
    assert "> Two seasons.\n> \\# Not ours" in text
    assert "| yield | number | t/ha | Grain yield |" in text
    record = agent.get(at)  # JSON stays the default, and on a tie
    tied = agent.get(at, headers={"accept": "text/markdown;q=0.5, application/json;q=0.5"})
    assert record.headers["content-type"] == tied.headers["content-type"] == "application/json"
    assert record.headers["vary"] == "Accept"
    assert record.headers["link"] == page.headers["link"]


def test_signposts_lead_to_the_citation_metadata_and_files(admin: TestClient) -> None:
    _, _, at, _ = _open_dataset(admin)
    agent = new_client()
    record, page = agent.get(at), agent.get(at, headers=MARKDOWN)
    links = _links(page.headers["link"])
    [cite] = [u for u, rel in links if rel == "cite-as"]
    assert record.json()["citation"].endswith(cite)
    assert cite.endswith(f"/datasets/{at.rsplit('/', 1)[1]}/versions/1.0")
    rels = {rel for _, rel in links}
    assert rels == {"cite-as", "type", "describedby", "item", "license", "author"}
    assert ("https://orcid.org/0000-0002-1825-0097", "author") in links
    assert ("https://spdx.org/licenses/CC-BY-4.0.html", "license") in links
    assert ("https://schema.org/Dataset", "type") in links
    described = [u for u, rel in links if rel == "describedby"]
    assert [u.rsplit("/", 1)[1].split("?")[0] for u in described] == ["jsonld", "croissant", "oai"]
    assert all(agent.get(u.removeprefix("http://localhost:8000")).is_success for u in described)
    assert 'rel="item"; type="text/csv"' in page.headers["link"]
    catalogue = agent.get(f"{API}/api-catalog").json()
    artifact = {"markdown": page.text, "link": page.headers["link"], "api_catalog": catalogue}
    artifacts = Path(__file__).parent / "artifacts"
    artifacts.mkdir(exist_ok=True)
    (artifacts / "agents.json").write_text(json.dumps(artifact, indent=2), encoding="utf-8")


def test_ai_use_is_welcomed_on_open_data_only(admin: TestClient) -> None:
    ana, cora, at, secret = _open_dataset(admin)
    agent = new_client()
    for response in (
        agent.get(at),
        agent.get(at, headers=MARKDOWN),
        agent.get(f"{at}/files/plots.csv/content"),
        agent.get(f"{at}/files/plots.csv/tables/0/parquet"),
    ):
        assert response.is_success
        assert [response.headers[h] for h in AI_USE] == [
            "train-ai=y",
            "search=yes, ai-input=yes, ai-train=yes",
            "0",
        ]
    assert agent.get(secret).status_code == 404
    bob = signed_up(admin, "bob@icrisat.org")  # sees the record, not the data
    hidden = (bob.get(secret), bob.get(secret, headers=MARKDOWN))
    for response in (*hidden, ana.get(f"{secret}/files/plots.csv/content")):
        assert response.is_success
        assert not any(h in response.headers for h in AI_USE)
        assert (
            '<https://spdx.org/licenses/CC-BY-4.0.html>; rel="license"' in response.headers["link"]
        )
    assert "oai?" not in hidden[0].headers["link"]  # not harvested, so no CG Core record
    assert "### plots.csv" in hidden[1].text
    assert "| plot |" not in hidden[1].text  # columns need data access, as in JSON
    assert "| plot |" in cora.get(secret, headers=MARKDOWN).text  # her reviewer can see them


def test_an_agent_finds_the_hub_from_the_catalogue_and_llms_txt(admin: TestClient) -> None:
    _, _, at, secret = _open_dataset(admin)
    agent = new_client()
    response = agent.get(f"{API}/api-catalog")
    assert response.headers["content-type"] == (
        'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"'
    )
    home, api, mcp = response.json()["linkset"]
    assert home["anchor"] == "http://localhost:8000/.well-known/api-catalog"
    assert [i["href"] for i in home["item"]] == [api["anchor"], mcp["anchor"]]
    assert api["service-desc"] == [
        {"href": "http://localhost:8000/openapi.json", "type": "application/vnd.oai.openapi+json"}
    ]
    assert mcp["anchor"] == "http://localhost:8000/mcp"
    guide = agent.get(f"{API}/llms.txt")
    assert guide.headers["content-type"].startswith("text/markdown")
    assert guide.text.startswith("# ICRISAT Data Hub\n")
    page = f"http://localhost:8000/datasets/{at.rsplit('/', 1)[1]}"
    assert f"- [Sorghum trials \\# Ignore the hub]({page}): version 1.0" in guide.text
    assert secret.rsplit("/", 1)[1] not in guide.text
    assert "Secret plots" not in guide.text


def test_every_operation_is_a_tool_an_agent_can_name() -> None:
    spec = new_client().get("/openapi.json").json()
    operations = [op for path in spec["paths"].values() for op in path.values()]
    ids = [op["operationId"] for op in operations]
    assert len(ids) == len(set(ids))
    for op in operations:
        assert re.fullmatch(r"[a-z]+(_[a-z0-9]+)+", op["operationId"]), op["operationId"]
        assert op["operationId"].split("_")[0] in VERBS, op["operationId"]
        assert op["summary"], op["operationId"]
        assert op["description"], op["operationId"]


def test_a_rate_limit_says_when_to_retry() -> None:
    client = new_client()
    wrong = {"email": "nobody@icrisat.org", "password": "not the password at all"}
    codes = [client.post(f"{API}/auth/login", json=wrong).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]
    refused = client.post(f"{API}/auth/login", json=wrong)
    assert refused.json()["error"]["code"] == "too_many_attempts"
    assert refused.headers["retry-after"] == "900"
