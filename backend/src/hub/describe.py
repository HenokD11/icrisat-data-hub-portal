"""Profile every column and draft a Frictionless Table Schema v2 dictionary (plan M4).

A column takes the most specific type that at least 95% of its values fit; the values that do
not are counted, never hidden ("3 of 4,210 values are not numbers"). Columns named like a Carob
terminag variable get its unit, ontology term and range check (hub.terminag).
ponytail: profiles the first PROFILE_ROWS rows (at most MAX_CELLS cells) in memory;
hub.quality queries every row.
"""

import math
import re
import statistics
from collections import Counter
from collections.abc import Iterator
from datetime import date
from itertools import islice
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from hub.metadata import Text, Title
from hub.tables import PARSERS, READERS, FieldType, Row, Table, UnreadableError
from hub.terminag import Term, match, terms_in

PROFILE_ROWS = 100_000
MAX_CELLS = 5_000_000  # a wide table is profiled on fewer rows
CLIP = 200  # characters kept of a value quoted in a profile
NAME = 300  # characters kept of a column name
FIT = 0.95
BINS = 10
TOP = 10
Url = Annotated[str, StringConstraints(max_length=2_000, pattern=r"^https?://[^\s\x00-\x1f]+$")]
UNIT = re.compile(r"-?\d[\d.,]*\s*(%|[^\W\d_]\S*)")  # "12 kg", "3.5t/ha", "45%"
SUMMARY = re.compile(
    r"(grand )?(mean|average|avg|total|sum)|cv ?(%|\(%\))?|lsd.*|s\.?e\.?[dm]?|s\.?d\.?|std.*",
    re.IGNORECASE,
)  # Carob's guidance: these rows belong in a report, not the data


class NumberStats(BaseModel):
    kind: Literal["number"] = "number"
    min: float
    max: float
    mean: float
    quartiles: list[float]  # 25th, 50th (median), 75th percentiles
    histogram: list[int]  # BINS equal-width bins from min to max


class DateStats(BaseModel):
    kind: Literal["date"] = "date"
    min: date
    max: date


class TextStats(BaseModel):
    kind: Literal["text"] = "text"
    top: list[tuple[str, int]]


class Column(BaseModel):
    name: str
    type: FieldType
    count: int  # non-empty values
    empty: int
    distinct: int
    not_type: int  # non-empty values that do not fit `type`
    odd: list[str] = []  # up to 3 of them
    units: int = 0  # of them, numbers written with a unit ("12 kg")
    variants: int = 0  # values that differ from another only in case or spacing
    out_of_range: int = 0  # outside the terminag range, when the column matched one
    stats: Annotated[NumberStats | DateStats | TextStats, Field(discriminator="kind")] | None


class SchemaField(BaseModel):
    """A Table Schema v2 field. `name` and `type` come from the data; the owner edits the rest."""

    name: str
    type: FieldType
    title: Title | None = None
    description: Text | None = None
    unit: Title | None = None
    standard_name: Title | None = None  # the Carob terminag variable
    rdfType: Url | None = None  # noqa: N815  # Table Schema's name: an ontology term URI


class TableSchema(BaseModel):
    fields: list[SchemaField]


class TableOut(BaseModel):
    name: str
    rows: int
    profiled_rows: int
    columns: list[Column]
    table_schema: TableSchema  # the data dictionary
    summary_rows: int = 0  # rows labelled Mean, Total, CV%, LSD...
    fingerprint: str | None = None  # the same for the same table in any format (hub.parquet)


def _histogram(numbers: list[float], low: float, high: float) -> list[int]:
    width = (high - low) / BINS or 1
    counts = Counter(min(int((n - low) / width), BINS - 1) for n in numbers)
    return [counts[i] for i in range(BINS)]


def _stats(kind: FieldType, parsed: list[object]) -> NumberStats | DateStats | TextStats | None:
    if not parsed:
        return None
    if kind == "date":
        dates = [d for d in parsed if isinstance(d, date)]
        return DateStats(min=min(dates), max=max(dates))
    if kind == "string":
        top = Counter(str(v) for v in parsed).most_common(TOP)
        return TextStats(top=[(v[:CLIP], n) for v, n in top])
    numbers = [float(n) for n in parsed if isinstance(n, int | float)]
    low, high = min(numbers), max(numbers)
    quartiles = statistics.quantiles(numbers, n=4) if len(numbers) > 1 else numbers * 3
    return NumberStats(
        min=low,
        max=high,
        mean=statistics.fmean(numbers),
        quartiles=quartiles,
        histogram=_histogram(numbers, low, high),
    )


def _fit(present: list[str]) -> tuple[FieldType, list[object], list[str]]:
    """The type, the parsed values that fit it, and the values that do not."""
    for candidate, parse in PARSERS:
        attempt = [parse(v) for v in present]
        fitting = [p for p in attempt if p is not None]
        if present and len(fitting) >= FIT * len(present):
            return (
                candidate,
                fitting,
                [v for v, p in zip(present, attempt, strict=True) if p is None],
            )
    return "string", list(present), []


def _column(name: str, values: list[str | None], term: Term | None) -> Column:
    present = [v for v in values if v is not None]
    kind, parsed, misfits = _fit(present)
    numbers = [float(n) for n in parsed if isinstance(n, int | float)]
    low = term.low if term and term.low is not None else -math.inf
    high = term.high if term and term.high is not None else math.inf
    outside = [n for n in numbers if not low <= n <= high]
    return Column(
        name=name,
        type=kind,
        count=len(present),
        empty=len(values) - len(present),
        distinct=len(set(present)),
        not_type=len(present) - len(parsed),
        odd=[v[:CLIP] for v in list(dict.fromkeys(misfits))[:3]],
        units=sum(1 for v in misfits if UNIT.fullmatch(v)),
        variants=_variants(present) if kind == "string" else 0,
        out_of_range=len(outside),
        stats=_stats(kind, parsed),
    )


def _variants(values: list[str]) -> int:
    groups = Counter(" ".join(v.split()).casefold() for v in set(values))
    return sum(n for n in groups.values() if n > 1)


def _names(header: Row, width: int) -> list[str]:
    """Unique, non-empty column names: blanks become column_N, repeats get _2, _3. Names that
    differ only in case are repeats, as for DuckDB."""
    names: list[str] = []
    last: dict[str, int] = {}  # each name taken, casefolded: the last suffix tried after it
    for index in range(width):
        given = header[index] if index < len(header) else None
        base = given[:NAME] if given else f"column_{index + 1}"
        name = base
        while name.casefold() in last:
            last[base.casefold()] += 1
            name = f"{base}_{last[base.casefold()]}"
        last[name.casefold()] = 1
        names.append(name)
    return names


def _sample(header: Row, rows: Iterator[Row]) -> tuple[list[Row], int]:
    """The rows to profile, fewer when the table is wide, and the table's width."""
    sample: list[Row] = []
    width = len(header)
    for row in islice(rows, PROFILE_ROWS):
        sample.append(row)
        width = max(width, len(row))
        if len(sample) * width >= MAX_CELLS:
            break
    return sample, width


def _field(column: Column, term: Term | None) -> SchemaField:
    if term is None:
        return SchemaField(name=column.name, type=column.type)
    obo = f"http://purl.obolibrary.org/obo/{term.obo}" if term.obo else None
    return SchemaField(
        name=column.name,
        type=column.type,
        description=term.description,
        unit=term.unit,
        standard_name=term.name,
        rdfType=obo,
    )


def _table(table: Table, terms: dict[str, Term]) -> TableOut:
    name, header, rows = table
    sample, width = _sample(header, rows)
    names = _names(header, width)
    columns: list[Column] = []
    for index, column_name in enumerate(names):
        values = [r[index] if index < len(r) else None for r in sample]
        columns.append(_column(column_name, values, match(terms, column_name)))
    fields = [_field(c, match(terms, c.name)) for c in columns]
    total = len(sample) + sum(1 for _ in rows)
    return TableOut(
        name=name,
        rows=total,
        profiled_rows=len(sample),
        columns=columns,
        table_schema=TableSchema(fields=fields),
        summary_rows=sum(bool(SUMMARY.fullmatch(next(filter(None, r), ""))) for r in sample),
    )


def describe(path: Path, kind: str, terminag: Path | None) -> list[TableOut]:
    """Every table in the file. Raises UnreadableError when a CSV or Excel file holds no table."""
    reader = READERS.get(kind)
    if reader is None:
        return []
    terms = terms_in(terminag) if terminag else {}
    tables = [_table(t, terms) for t in reader(path)]
    if kind != "docx" and not any(t.columns for t in tables):
        raise UnreadableError("no table was found")
    return tables
