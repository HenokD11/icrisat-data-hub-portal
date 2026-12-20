"""Parquet copies (plan M4): every table of a stored file is also saved as typed Parquet next to
the original, which stays the preservation copy. Query, preview and table downloads read the
copy. A copy is named after the original (its SHA-256) and the table's position, so identical
files share it; one that is missing, for a file stored before copies existed, is made the first
time it is needed.
"""

import csv
from collections.abc import Callable, Iterable
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

import duckdb

from hub.describe import TableOut
from hub.models import DatasetFile
from hub.settings import settings
from hub.tables import PARSERS, READERS, Row

CASTS = {"integer": "BIGINT", "number": "DOUBLE", "date": "DATE", "string": "VARCHAR"}
NUMERIC = ("integer", "number")
PARSE = dict(PARSERS)
LIMITS: dict[str, str | bool | int | float | list[str]] = {
    "threads": 1,
    # I/O threads default to 4 per core whatever `threads` says, each with its own malloc arena,
    # so on 8+ cores DuckDB could not start under hub.query's address-space cap.
    "async_threads": 1,
    "memory_limit": "512MB",
    "max_temp_directory_size": "0B",  # never spill to disk: too much work fails as out of memory
    "autoinstall_known_extensions": False,
    "autoload_known_extensions": False,
}


def quoted(name: str) -> str:
    """An SQL identifier."""
    return '"' + name.replace('"', '""') + '"'


def stored(digest: str) -> Path:
    """Where the bytes of a file live."""
    return settings().files_dir / digest[:2] / digest


def kind_of(name: str) -> str:
    """`csv` for plots.CSV."""
    return Path(name).suffix[1:].lower()


def tables_of(file: DatasetFile) -> list[TableOut]:
    return [TableOut.model_validate(t) for t in file.tables]


def copy_path(original: Path, index: int) -> Path:
    return original.with_name(f"{original.name}.{index}.parquet")


def _cell(value: str | None, parse: Callable[[str], object | None] | None) -> str | None:
    """The value as the profile reads it for its column's type ("20240105" is 2024-01-05), or
    None when it does not fit; the cast below then changes nothing."""
    if value is None or parse is None:
        return value
    parsed = parse(value)
    return None if parsed is None else str(parsed)


def _write(
    con: duckdb.DuckDBPyConnection, rows: Iterable[Row], table: TableOut, path: Path
) -> None:
    """One table: its cells as text, cast to the profiled types (a cell that does not fit becomes
    NULL), written atomically so a reader never sees half a file."""
    columns = [c.name for c in table.columns]
    width = len(columns)
    parsers = [PARSE.get(c.type) for c in table.columns]
    unique = uuid4().hex
    text = path.with_name(f"{path.name}.{unique}.csv")
    part = path.with_name(f"{path.name}.{unique}.part")
    try:
        with text.open("w", newline="", encoding="utf-8") as handle:
            csv.writer(handle, lineterminator="\n", quoting=csv.QUOTE_ALL).writerows(
                ([_cell(v, p) for v, p in zip(r, parsers, strict=False)] + [None] * width)[:width]
                for r in rows
            )  # every value quoted, so a lone carriage return stays in its cell; "" reads as NULL
        typed = ", ".join(
            f"TRY_CAST({quoted(c.name)} AS {CASTS[c.type]}) AS {quoted(c.name)}"
            for c in table.columns
        )
        target = str(part).replace("'", "''")
        # Load as text first: DuckDB 2.0 pushes a TRY_CAST over read_csv into the scan as a strict
        # cast, so one bad cell would fail the whole table.
        con.execute(
            "CREATE OR REPLACE TEMP TABLE cells AS SELECT * FROM read_csv(?, auto_detect = false, "
            "header = false, delim = ',', quote = '\"', escape = '\"', new_line = '\\n', "
            "columns = ?)",
            [str(text), dict.fromkeys(columns or ["empty"], "VARCHAR")],
        )
        copy = f"COPY (SELECT {typed or 'NULL AS empty'} FROM cells) TO '{target}' (FORMAT parquet)"  # noqa: S608
        con.execute(copy)  # names are quoted; the target is a server-made path
        part.replace(path)
    finally:  # a failed copy leaves nothing behind
        text.unlink(missing_ok=True)
        part.unlink(missing_ok=True)


def table_copies(original: Path, kind: str, tables: list[TableOut]) -> list[Path]:
    """The Parquet copy of each table, made now if missing."""
    paths = [copy_path(original, i) for i in range(len(tables))]
    if all(p.exists() for p in paths):
        return paths
    with duckdb.connect(config=LIMITS) as con:
        read = READERS[kind](original)
        for (_, _, rows), table, path in zip(read, tables, paths, strict=False):
            _write(con, rows, table, path)
    return paths


def copies_of(file: DatasetFile) -> list[Path]:
    """The Parquet copy of each of the file's tables, made now if missing."""
    return table_copies(stored(file.sha256), kind_of(file.name), tables_of(file))


def fingerprinted(paths: list[Path], tables: list[TableOut]) -> list[TableOut]:
    """Each table with its fingerprint, from its copy: numbers compare as numbers, everything
    else as text, and row order is ignored, so a CSV re-saved as Excel gives the same value."""
    found: list[TableOut] = []
    with duckdb.connect(config=LIMITS) as con:
        for path, table in zip(paths, tables, strict=True):
            values = ", ".join(
                f"CAST({quoted(c.name)} AS {'DOUBLE' if c.type in NUMERIC else 'VARCHAR'})"
                for c in table.columns
            )
            query = f"SELECT sum(hash({values})::HUGEINT) FROM read_parquet(?)"  # noqa: S608
            total = con.execute(query, [str(path)]).fetchone() if values and table.rows else None
            names = "|".join(c.name for c in table.columns)
            mark = sha256(f"{names}|{total[0]}".encode()).hexdigest() if total else None
            found.append(table.model_copy(update={"fingerprint": mark}))
    return found
