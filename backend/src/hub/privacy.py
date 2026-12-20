"""Personal-data check (plan M4): findings in the quality report for a person to review. It never
clears a dataset by itself. Column names that suggest personal data; phone numbers and email
addresses among every value of text columns, with masked examples only; coordinates given to 4
or more decimal places (about 11 m); and a k-anonymity count: rows whose values on likely
identifying columns are shared by fewer than K rows.

ponytail: regular expressions only. Presidio (names, addresses and ids inside free text, other
languages) is the upgrade.
"""

import re
from typing import Literal

import duckdb

from hub.describe import TableOut
from hub.parquet import quoted

PrivacyCheck = Literal[
    "personal_column", "phone_numbers", "email_addresses", "precise_coordinates", "small_groups"
]
Flag = tuple[PrivacyCheck, str | None, int, list[str]]  # check, column, count, examples

K = 5  # policy, not settled: the fewest rows that may share their identifying values
LATITUDE = {"lat", "latitude"}
LONGITUDE = {"lon", "long", "lng", "longitude"}
PERSONAL = re.compile(
    r"(^|_)((farmer|person|respondent|head|first|last|full|given|sur)_?name|phone|mobile|tel"
    r"|telephone|msisdn|e_?mail|national_?id|passport|address|dob|date_of_birth|birth_?date)(_|$)"
)
IDENTIFYING = re.compile(r"(^|_)(village|kebele|district|woreda|location|age|sex|gender)(_|$)")
PATTERNS: list[tuple[PrivacyCheck, str]] = [
    ("phone_numbers", r"\+\d([ -]?\d){7,14}|\d([ -]?\d){8,12}"),  # +NNN… or 9 to 13 digits
    ("email_addresses", r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}"),
]


def _words(name: str) -> str:
    """`Farmer Name` -> `farmer_name`, so the patterns match whole words."""
    return re.sub(r"[^a-z0-9]+", "_", name.lower())


def _masked(value: str) -> str:
    """Enough to see what kind of value it is, never the value: +2519…78, a…@example.org."""
    local, at, domain = value.partition("@")
    return f"{local[:1]}…@{domain}" if at else f"{value[:5]}…{value[-2:]}"


def _matching(
    con: duckdb.DuckDBPyConnection, column: str, check: PrivacyCheck, pattern: str
) -> Flag:
    value = f"trim({quoted(column)})"
    count, examples = con.execute(
        f"SELECT count(*), list(DISTINCT {value})[:3] FROM t "  # noqa: S608
        f"WHERE regexp_full_match({value}, $1)",
        [pattern],
    ).fetchone() or (0, [])
    return check, column, count, [_masked(v) for v in examples or []]


def _precise(con: duckdb.DuckDBPyConnection, column: str) -> Flag:
    decimals = f"length(split_part(CAST({quoted(column)} AS VARCHAR), '.', 2))"
    (count,) = con.execute(f"SELECT count(*) FROM t WHERE {decimals} >= 4").fetchone() or (0,)  # noqa: S608
    return "precise_coordinates", column, count, []


def _small_groups(con: duckdb.DuckDBPyConnection, columns: list[str]) -> list[Flag]:
    """Rows sharing their values on `columns` with fewer than K rows; the columns as examples."""
    if not columns:
        return []
    keys = ", ".join(quoted(c) for c in columns)
    (count,) = con.execute(
        f"SELECT coalesce(sum(n), 0) FROM (SELECT count(*) AS n FROM t GROUP BY {keys}) "  # noqa: S608
        "WHERE n < $1",
        [K],
    ).fetchone() or (0,)
    return [("small_groups", None, int(count), columns)]


def personal(con: duckdb.DuckDBPyConnection, table: TableOut) -> list[Flag]:
    """Findings for the table in view `t`; quality.py drops those with a zero count."""
    found: list[Flag] = [
        ("personal_column", c.name, 1, []) for c in table.columns if PERSONAL.search(_words(c.name))
    ]
    text = [c.name for c in table.columns if c.type == "string"]
    found += [_matching(con, name, *pattern) for name in text for pattern in PATTERNS]
    places = [c.name for c in table.columns if c.name.lower() in LATITUDE | LONGITUDE]
    found += [_precise(con, name) for name in places]
    flagged = {
        column for check, column, count, _ in found if count and check != "precise_coordinates"
    }
    identifying = [
        c.name for c in table.columns if c.name in flagged or IDENTIFYING.search(_words(c.name))
    ]
    return found + _small_groups(con, identifying)
