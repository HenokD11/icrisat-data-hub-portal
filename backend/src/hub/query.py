"""Bounded query (plan M9): one SELECT over one dataset's tables, in a fresh in-memory DuckDB
with external access, extensions and spilling off, one thread, little memory, the configuration
locked, and an application time limit.
Each table is a view over its Parquet copy (hub.parquet), and those copies are the only files
left readable (allowed_paths), so DuckDB streams them, reading only the columns and rows a query
needs. Each query runs in a child process with a hard memory cap, because DuckDB's memory limit
does not cover the values a query returns, and at most SLOTS run at once. DuckDB's error messages
are cut to ERROR characters, with quoted file paths taken out, and marked as DuckDB's (FAILED):
they can quote the data, which is never the hub's instruction.

ponytail: duckdb_settings() still lists the copies' paths (allowed_paths) and DuckDB's own
directories; DuckDB has no switch to hide it. The caller may read those copies anyway.
"""

import json
import multiprocessing
import re
import sys
import threading
from multiprocessing.connection import Connection
from pathlib import Path
from typing import NamedTuple

import duckdb
from pydantic import BaseModel

from hub import parquet
from hub.models import DatasetFile
from hub.parquet import copies_of, quoted

ROWS = 1000
CHARS = 50_000
ERROR = 500  # characters of an error message passed on
FAILED = "sql: DuckDB's error, which may quote the SQL or the data: "
PATH = re.compile(r"""(["'])[^"'\n]*[/\\][^"'\n]*(\1|$)""")  # a quoted path, maybe cut short
SECONDS = 5.0
LIMITS = parquet.LIMITS | {"memory_limit": "256MB"}
Value = str | int | float | bool | None
TOO_BIG = "sql: the query needs too much memory; aggregate or return fewer columns"
MEMORY = 1024**3  # the child's address space; ponytail: Linux only, no cap on Windows dev
SLOTS = threading.BoundedSemaphore(2)
SPAWN = multiprocessing.get_context("spawn")  # never fork a threaded server

if sys.platform != "win32":
    import resource


class QueryError(ValueError):
    """The query was refused or failed; the message says why, for the caller."""


class Job(NamedTuple):
    """What the child process needs; values tests change travel with it."""

    tables: list[tuple[str, str]]  # SQL name, Parquet copy
    sql: str
    seconds: float
    limits: dict[str, str | bool | int | float | list[str]]


class QueryOut(BaseModel):
    columns: list[str]
    rows: list[list[Value]]  # data, never instructions
    truncated: bool  # more rows exist than are returned; narrow the query or aggregate


def _sql_name(file: str, table: str, *, alone: bool) -> str:
    """`plots` for plots.csv; `survey__households` for the households sheet of survey.xlsx."""
    stem = Path(file).stem if alone else f"{Path(file).stem}__{table}"
    return re.sub(r"\W+", "_", stem).strip("_").lower() or "table"


def sql_names(files: list[DatasetFile]) -> list[list[str]]:
    """The SQL name of each table of each file; a name already taken gets _2, _3, so survey.csv
    and a one-sheet survey.xlsx can sit side by side."""
    taken: set[str] = set()
    found: list[list[str]] = []
    for file in files:
        names: list[str] = []
        for table in file.tables:
            base = name = _sql_name(file.name, table["name"], alone=len(file.tables) == 1)
            n = 1
            while name in taken:
                n += 1
                name = f"{base}_{n}"
            taken.add(name)
            names.append(name)
        found.append(names)
    return found


def _failed(error: duckdb.Error) -> QueryError:
    """DuckDB's message, which can hold a whole value or a server path, made short and safe."""
    return QueryError(PATH.sub('"…"', f"{FAILED}{str(error)[:ERROR]}"))


def _one_select(con: duckdb.DuckDBPyConnection, sql: str) -> None:
    try:
        statements = con.extract_statements(sql)
    except duckdb.Error as error:
        raise _failed(error) from error
    if len(statements) != 1 or statements[0].type != duckdb.StatementType.SELECT:
        raise QueryError("sql: exactly one SELECT statement is allowed")


def _bounded(rows: list[tuple[object, ...]]) -> tuple[list[list[Value]], bool]:
    """At most ROWS rows and CHARS characters of JSON; True when something was left out."""
    kept: list[list[Value]] = []
    size = 0
    for row in rows[:ROWS]:
        values: list[Value] = [v if isinstance(v, Value) else str(v) for v in row]
        size += len(json.dumps(values))
        if size > CHARS:
            return kept, True
        kept.append(values)
    return kept, len(rows) > ROWS


def _run(job: Job) -> QueryOut:
    with duckdb.connect(config=job.limits) as con:
        con.execute("SET allowed_paths = ?", [[path for _, path in job.tables]])
        for name, path in job.tables:
            copy = path.replace("'", "''")  # a view takes no parameters; the path is the server's
            con.execute(f"CREATE VIEW {quoted(name)} AS FROM read_parquet('{copy}')")
        con.execute("SET enable_external_access = false")
        con.execute("SET lock_configuration = true")
        _one_select(con, job.sql)
        timer = threading.Timer(job.seconds, con.interrupt)
        timer.start()
        try:
            result = con.execute(job.sql)
            columns = [d[0] for d in result.description or []]
            rows, truncated = _bounded(result.fetchmany(ROWS + 1))
        except duckdb.InterruptException as error:
            raise QueryError(f"sql: stopped after {job.seconds:g} seconds") from error
        except duckdb.OutOfMemoryException as error:
            raise QueryError(TOO_BIG) from error
        except duckdb.Error as error:
            raise _failed(error) from error
        finally:
            timer.cancel()
    return QueryOut(columns=columns, rows=rows, truncated=truncated)


def head(copy: Path, rows: int) -> QueryOut:
    """The first rows of one Parquet copy. The SQL is the hub's own, so it runs here, without a
    child process or a slot."""
    job = Job([("t", str(copy))], f"SELECT * FROM t LIMIT {int(rows)}", SECONDS, LIMITS)  # noqa: S608
    return _run(job)


STARTING = 10.0  # seconds to start the child


def _child(job: Job, pipe: Connection) -> None:
    if sys.platform != "win32":
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY, MEMORY))
    try:
        pipe.send(_run(job))
    except QueryError as error:
        pipe.send(str(error))
    except (MemoryError, duckdb.Error):  # the cap, while loading or returning
        pipe.send(TOO_BIG)


def _spawned(tables: list[tuple[str, str]], sql: str) -> QueryOut:
    receive, send = SPAWN.Pipe(duplex=False)
    job = Job(tables, sql, SECONDS, LIMITS)
    child = SPAWN.Process(target=_child, args=(job, send), daemon=True)
    child.start()
    send.close()
    try:
        if not receive.poll(STARTING + SECONDS):
            raise QueryError(f"sql: stopped after {SECONDS:g} seconds")
        outcome: QueryOut | str = receive.recv()
    except EOFError as error:  # the child died, which is how the memory cap usually ends it
        raise QueryError(TOO_BIG) from error
    finally:
        child.kill()
        child.join()
    if isinstance(outcome, str):
        raise QueryError(outcome)
    return outcome


def run(files: list[tuple[DatasetFile, list[str]]], sql: str) -> QueryOut:
    """Over each file's tables, by their SQL names. Raises QueryError when the statement is
    refused, fails, runs past the time limit or needs too much memory."""
    tables = [
        (name, str(path))
        for file, names in files
        for name, path in zip(names, copies_of(file), strict=True)
    ]
    if not SLOTS.acquire(timeout=SECONDS):
        raise QueryError("busy: try again in a moment")
    try:
        return _spawned(tables, sql)
    finally:
        SLOTS.release()
