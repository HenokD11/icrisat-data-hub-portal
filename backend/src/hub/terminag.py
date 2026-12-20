"""Carob's terminag vocabulary (github.com/controvoc/terminag): standard variable names, units,
valid ranges and ontology terms. Read from TERMINAG_DIR (its variables/ folder) when set; it is
not bundled while the licence question is open.
"""

import csv
import re
from functools import cache
from pathlib import Path

from pydantic import BaseModel


class Term(BaseModel):
    name: str
    unit: str | None
    low: float | None
    high: float | None
    description: str | None
    obo: str | None  # e.g. AGRO_00000176


def _bound(text: str | None) -> float | None:
    try:
        return float(text) if text else None
    except ValueError:
        return None


@cache
def terms_in(folder: Path) -> dict[str, Term]:
    """Every variables_*.csv: name, type, unit, vocabulary, ..., valid_min, valid_max, ..."""
    terms: dict[str, Term] = {}
    for path in sorted(folder.glob("variables_*.csv")):
        with path.open(encoding="utf-8", newline="") as handle:
            for row in csv.DictReader(handle):
                terms[row["name"]] = Term(
                    name=row["name"],
                    unit=row.get("unit") or None,
                    low=_bound(row.get("valid_min")),
                    high=_bound(row.get("valid_max")),
                    description=row.get("description") or None,
                    obo=row.get("obo") or None,
                )
    return terms


def match(terms: dict[str, Term], header: str) -> Term | None:
    """'Plant density (plants/ha)' matches plant_density: units in brackets are ignored."""
    return terms.get(re.sub(r"\W+", "_", re.sub(r"\(.*?\)", "", header)).strip("_").lower())
