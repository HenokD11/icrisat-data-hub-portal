"""Quality report (plan M4): what a curator checks before publishing, table by table. From the
profile: empty cells, values that break a column's type, numbers written with units, spelling
variants, summary rows, blank headers and values outside a terminag range. From DuckDB over the
Parquet copy, every row: complete and duplicate rows, implausible dates, impossible coordinates
and points outside the stated bounding box; personal data, by hub.privacy. Each finding is a
count, with examples where helpful; none blocks submission. The DuckDB work runs after the
database session is committed, in one of hub.query's SLOTS (503 `busy` when none frees up), and
a table too big for DuckDB's memory is a 422 `too_big`.

ponytail: a box across the antimeridian is checked as if it were not; accepted-value lists
(Carob's crops) come with editable vocabularies.
"""

import re
from pathlib import Path
from typing import Literal

import duckdb
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from hub import query
from hub.db import DB, get_or_404
from hub.describe import TableOut
from hub.files import FileName
from hub.gates import Profiled
from hub.metadata import BoundingBox, Metadata
from hub.models import DatasetFile
from hub.parquet import LIMITS, NUMERIC, copies_of, quoted, tables_of
from hub.privacy import LATITUDE, LONGITUDE, PrivacyCheck, personal

Check = (
    PrivacyCheck
    | Literal[
        "empty",
        "not_type",
        "units_in_numbers",
        "spelling_variants",
        "out_of_range",
        "blank_header",
        "summary_rows",
        "duplicate_rows",
        "implausible_dates",
        "impossible_coordinates",
        "outside_coverage",
    ]
)
BLANK = re.compile(r"column_\d+")  # the name given to a column without a header

router = APIRouter(tags=["Files"])


class Finding(BaseModel):
    check: Check
    column: str | None = None
    count: int
    examples: list[str] = []


class TableQuality(BaseModel):
    name: str
    rows: int
    complete_rows: int  # a value in every column
    findings: list[Finding]


class Quality(BaseModel):
    file: str
    tables: list[TableQuality]


def _profiled(table: TableOut) -> list[Finding]:
    found = [Finding(check="summary_rows", count=table.summary_rows)]
    for c in table.columns:
        found += [
            Finding(check="empty", column=c.name, count=c.empty),
            Finding(check="not_type", column=c.name, count=c.not_type, examples=c.odd),
            Finding(check="units_in_numbers", column=c.name, count=c.units),
            Finding(check="spelling_variants", column=c.name, count=c.variants),
            Finding(check="out_of_range", column=c.name, count=c.out_of_range),
            Finding(check="blank_header", column=c.name, count=int(bool(BLANK.fullmatch(c.name)))),
        ]
    return found


def _count(con: duckdb.DuckDBPyConnection, check: Check, where: str, column: str) -> Finding:
    """Rows matching `where`, with up to 3 of the column's values among them."""
    query = (
        f"SELECT count(*), list(DISTINCT CAST({quoted(column)} AS VARCHAR))[:3] FROM t "  # noqa: S608
        f"WHERE {where}"
    )
    count, examples = con.execute(query).fetchone() or (0, [])
    return Finding(check=check, column=column, count=count, examples=examples or [])


def _coordinates(
    con: duckdb.DuckDBPyConnection, table: TableOut, box: BoundingBox | None
) -> list[Finding]:
    numeric = [c.name for c in table.columns if c.type in NUMERIC]
    name = next((n for n in numeric if n.lower() in LATITUDE), None)
    other = next((n for n in numeric if n.lower() in LONGITUDE), None)
    if name is None or other is None:
        return []
    lat, lon = quoted(name), quoted(other)
    found = [_count(con, "impossible_coordinates", f"abs({lat}) > 90 OR abs({lon}) > 180", name)]
    if box:
        inside = (
            f"{lat} BETWEEN {box.south} AND {box.north} AND {lon} BETWEEN {box.west} AND {box.east}"
        )
        valid = f"abs({lat}) <= 90 AND abs({lon}) <= 180"
        found.append(_count(con, "outside_coverage", f"{valid} AND NOT ({inside})", name))
    return found


def _queried(
    con: duckdb.DuckDBPyConnection, path: Path, table: TableOut, box: BoundingBox | None
) -> TableQuality:
    target = str(path).replace("'", "''")
    view = f"CREATE OR REPLACE TEMP VIEW t AS SELECT * FROM read_parquet('{target}')"  # noqa: S608
    con.execute(view)  # a view takes no parameters; the path is the server's own
    filled = " AND ".join(f"{quoted(c.name)} IS NOT NULL" for c in table.columns) or "true"
    complete, duplicates = con.execute(
        f"SELECT count(*) FILTER (WHERE {filled}), "  # noqa: S608
        "count(*) - (SELECT count(*) FROM (SELECT DISTINCT * FROM t)) FROM t"
    ).fetchone() or (0, 0)
    found = [Finding(check="duplicate_rows", count=duplicates)]
    for c in table.columns:
        if c.type == "date":
            column = quoted(c.name)
            odd = f"{column} < DATE '1900-01-01' OR {column} > current_date"
            found.append(_count(con, "implausible_dates", odd, c.name))
    found += _coordinates(con, table, box) + _profiled(table)
    found += [
        Finding(check=k, column=c, count=n, examples=e) for k, c, n, e in personal(con, table)
    ]
    return TableQuality(
        name=table.name,
        rows=table.rows,
        complete_rows=complete,
        findings=[f for f in found if f.count],
    )


def _checked(file: DatasetFile, box: BoundingBox | None) -> list[TableQuality]:
    try:
        paths = copies_of(file)
        with duckdb.connect(config=LIMITS) as con:
            return [_queried(con, p, t, box) for p, t in zip(paths, tables_of(file), strict=True)]
    except duckdb.OutOfMemoryException as error:
        raise HTTPException(422, "too_big") from error


@router.get("/datasets/{dataset_id}/files/{name}/quality", response_model=Quality)
def get_quality_report(name: FileName, profiled: Profiled, db: DB) -> Quality | JSONResponse:
    """Findings for each table of the file; needs the same access as its profile."""
    _, version, _ = profiled
    file = get_or_404(db, DatasetFile, (version.id, name), "file_not_found")
    place = Metadata.model_validate(version.document).place
    db.expire_on_commit = False  # the file is read below from what is loaded
    db.commit()  # every row is read below; hold no connection meanwhile
    if not query.SLOTS.acquire(timeout=query.SECONDS):
        # app.py turns a 5xx HTTPException into server_error; this code is for the caller
        return JSONResponse({"error": {"code": "busy", "details": None}}, 503)
    try:
        box = place if isinstance(place, BoundingBox) else None
        found = _checked(file, box)
    finally:
        query.SLOTS.release()
    return Quality(file=name, tables=found)
