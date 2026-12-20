"""Journey (plan M9): an MCP client, over HTTP through the official SDK, searches, describes,
previews and queries published data; is refused restricted data and unsafe SQL, with short errors
that name no server path; queries a table too big to load whole; a token reads what its user may
read; calls over a token's limit are refused; and every call is in the audit log."""

import secrets
import sys
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

import anyio
import httpx2
import pytest
from conftest import API, audited, contributor, publish, signed_up, team, xlsx
from fastapi.testclient import TestClient
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp_types import Implementation

from hub import mcp_calls, query
from hub.app import HEADERS, app
from hub.settings import settings

CSV = b"plot,yield\n1,2.5\n2,3.5\n"
TOOLS = ["search_datasets", "describe_dataset", "preview_table", "query_dataset"]


def _datasets(admin: TestClient) -> tuple[str, str, TestClient]:
    """Ana's open and restricted sorghum datasets, published; returns their ids and Ana."""
    setup = team(admin)
    open_id, restricted_id = (
        publish(setup, {"plots.csv": CSV}, access_level=level).rsplit("/", 1)[1]
        for level in ("open", "restricted")
    )
    return open_id, restricted_id, setup[0]


def _token(client: TestClient) -> str:
    return client.post(f"{API}/auth/tokens", json={"name": "agent"}).json()["token"]


@asynccontextmanager
async def connected(
    token: str | None = None, client: Implementation | None = None
) -> AsyncGenerator[Client]:
    """An MCP client declaring itself as `client` (the SDK's own "mcp" by default)."""
    url = settings().public_url
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    transport = httpx2.ASGITransport(app=app)
    async with (
        app.router.lifespan_context(app),
        httpx2.AsyncClient(transport=transport, base_url=url, headers=headers) as http,
        Client(streamable_http_client(f"{url}/mcp", http_client=http), client_info=client) as mcp,
    ):
        yield mcp


async def called(client: Client, tool: str, **arguments: object) -> dict[str, Any]:
    result = await client.call_tool(tool, arguments)
    assert not result.is_error, result.content
    assert result.structured_content is not None
    return result.structured_content


async def _refusal(client: Client, tool: str, **arguments: object) -> str:
    result = await client.call_tool(tool, arguments)
    assert result.is_error, result.structured_content
    text: str = getattr(result.content[0], "text", "")
    return text.removeprefix(f"Error executing tool {tool}: ")


async def _anonymous(open_id: str, restricted_id: str) -> None:
    async with connected() as client:
        tools = (await client.list_tools()).tools
        assert [t.name for t in tools] == TOOLS
        assert all(t.annotations and t.annotations.read_only_hint for t in tools)
        found = await called(client, "search_datasets", search={"q": "sorghum"})
        assert [h["dataset"]["id"] for h in found["hits"]] == [open_id]  # open data only
        described = await called(client, "describe_dataset", dataset_id=open_id)
        assert described["tables"][0]["sql_name"] == "plots"
        assert [c["name"] for c in described["tables"][0]["columns"]] == ["plot", "yield"]
        preview = await called(client, "preview_table", dataset_id=open_id, sql_name="plots")
        assert preview["rows"] == [[1, 2.5], [2, 3.5]]
        mean = "SELECT avg(yield) AS mean FROM plots"
        assert (await called(client, "query_dataset", dataset_id=open_id, sql=mean))["rows"] == [
            [3.0]
        ]
        refused = await _refusal(client, "describe_dataset", dataset_id=restricted_id)
        assert refused.startswith("dataset_id:")


def test_an_anonymous_client_reads_published_open_data_only(admin: TestClient) -> None:
    open_id, restricted_id, _ = _datasets(admin)
    before = len(audited("tool_called"))
    anyio.run(_anonymous, open_id, restricted_id)
    calls = audited("tool_called")[before:]
    assert [e["tool"] for e in calls] == [*TOOLS, "describe_dataset"]  # the refused call too
    assert {(e["caller"].split(":")[0], e["client"]) for e in calls} == {("anonymous", "mcp/0.1.0")}


UNSAFE: dict[str, str | tuple[str, ...]] = {
    "SELECT 1; DROP TABLE plots": "sql: exactly one SELECT statement is allowed",
    "COPY plots TO 'stolen.csv'": "sql: exactly one SELECT statement is allowed",
    "SELECT * FROM read_text('pyproject.toml')": query.FAILED,  # DuckDB's text, marked as such
    "SELECT getenv('DATABASE_URL')": "sql:",
    "SELECT sum(hash(i)) FROM range(100000000000) t(i)": "sql: stopped after 1 seconds",
}
if sys.platform != "win32":  # the process cap is Linux's; Windows would try to hold 100 GB
    # a slow runner can reach the time limit first; either way the query is stopped
    UNSAFE["SELECT repeat('x', 100000000) FROM range(1001)"] = (query.TOO_BIG, "sql: stopped")


async def _unsafe(open_id: str) -> None:
    async with connected() as client:
        for sql, refusal in UNSAFE.items():
            answer = await _refusal(client, "query_dataset", dataset_id=open_id, sql=sql)
            assert answer.startswith(refusal), (sql, answer)
        for sql in ("SELECT error(repeat('y', 200000000))", "SELECT * FROM duckdb_secrets()"):
            answer = await _refusal(client, "query_dataset", dataset_id=open_id, sql=sql)
            assert answer.startswith("sql:"), answer[:1000]
            assert answer.startswith("sql:") and "stored_secrets" not in answer, answer
            assert len(answer) <= len(query.FAILED) + query.ERROR, answer
        many = await called(client, "query_dataset", dataset_id=open_id, sql="FROM range(5000)")
        assert (len(many["rows"]), many["truncated"]) == (1000, True)


def test_unsafe_sql_is_refused_or_stopped(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(query, "SECONDS", 1.0)
    open_id, _, _ = _datasets(admin)
    anyio.run(_unsafe, open_id)


async def _tokens(restricted_id: str, ana: str, bo: str) -> None:
    async with connected(bo) as client:
        described = await called(client, "describe_dataset", dataset_id=restricted_id)
        assert (described["data_access"], described["tables"]) == (False, [])
        sql = "SELECT count(*) FROM plots"
        refused = await _refusal(client, "query_dataset", dataset_id=restricted_id, sql=sql)
        assert refused.startswith("dataset_id: you may read this dataset's description")
    async with connected(ana) as client:
        assert (await called(client, "query_dataset", dataset_id=restricted_id, sql=sql))[
            "rows"
        ] == [[2]]


def test_a_token_reads_what_its_user_may_and_nothing_else_gets_in(admin: TestClient) -> None:
    _, restricted_id, ana = _datasets(admin)
    anyio.run(_tokens, restricted_id, _token(ana), _token(signed_up(admin, "bo@uon.ac.ke")))
    url = settings().public_url
    with TestClient(app, base_url=url) as client:
        body: dict[str, object] = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
        bad = client.post("/mcp", json=body, headers={"Authorization": "Bearer nope"})
        assert (bad.status_code, bad.headers["www-authenticate"]) == (401, "Bearer")
        evil = client.post("/mcp", json=body, headers={"Origin": "https://evil.example"})
        assert evil.status_code == 403
        big = client.post("/mcp", content=b" " * (1024**2 + 1))
        assert big.status_code == 413
        assert all(answer.headers[k] == v for answer in (bad, big) for k, v in HEADERS.items())


async def _limited(token: str, another: str) -> None:
    async with connected(token) as client:
        for _ in range(mcp_calls.CALLS):
            await called(client, "search_datasets")
        assert (await _refusal(client, "search_datasets")).startswith("too many calls")
    async with connected(another) as client:  # the same user's other agent: its own limit
        await called(client, "search_datasets")


def test_calls_over_the_limit_are_refused_per_token(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(mcp_calls, "CALLS", 3)  # 300 in the hub
    ana = contributor(admin)[0]
    anyio.run(_limited, _token(ana), _token(ana))


def _published(admin: TestClient, files: dict[str, bytes]) -> str:
    """Ana's open dataset holding `files`, published; returns its id."""
    return publish(team(admin), files, access_level="open").rsplit("/", 1)[1]


async def _streamed(dataset_id: str, rows: int) -> None:
    async with connected() as client:
        sql = "SELECT count(*), sum(plot) FROM notes"
        answer = await called(client, "query_dataset", dataset_id=dataset_id, sql=sql)
        assert answer["rows"] == [[rows, sum(range(rows))]]
        sql = "SELECT plot FROM notes LIMIT 2"
        answer = await called(client, "query_dataset", dataset_id=dataset_id, sql=sql)
        assert answer["rows"] == [[0], [1]]


def test_a_table_too_big_to_load_whole_is_still_queried(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """About 8 MB of notes against 2 MB of DuckDB memory: only the plot column is read."""
    monkeypatch.setitem(query.LIMITS, "memory_limit", "2MB")
    rows = 4000
    notes = "plot,notes\n" + "".join(f"{i},{secrets.token_hex(1000)}\n" for i in range(rows))
    anyio.run(_streamed, _published(admin, {"notes.csv": notes.encode()}), rows)


async def _same_names(dataset_id: str) -> None:
    async with connected() as client:
        described = await called(client, "describe_dataset", dataset_id=dataset_id)
        assert [t["sql_name"] for t in described["tables"]] == ["plots", "plots_2"]
        sql = "SELECT (SELECT count(*) FROM plots), (SELECT count(*) FROM plots_2)"
        assert (await called(client, "query_dataset", dataset_id=dataset_id, sql=sql))["rows"] == [
            [2, 1]
        ]


def test_files_with_the_same_table_name_are_told_apart(admin: TestClient) -> None:
    book = xlsx({"Sheet": [["plot"], [1]]})
    anyio.run(_same_names, _published(admin, {"plots.csv": CSV, "plots.xlsx": book}))
