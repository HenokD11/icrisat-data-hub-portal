"""Search (plan M7): full-text search over the newest released version of each dataset the
caller may see; title, then description, then column names and labels (only where the caller
may see the profile).

ponytail: the document is built per query with no index; store a tsvector with a GIN index
past about 10,000 datasets. Word text is not indexed. Facets count after every filter.
"""

import html
import re
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import (
    ColumnElement,
    Subquery,
    Text,
    case,
    cast,
    func,
    literal_column,
    or_,
    select,
    true,
)
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from hub.authz import RELEASED, Who, profile, record, who
from hub.datasets import DatasetOut, records
from hub.db import DB
from hub.metadata import AccessLevel, Country, Licence
from hub.models import Dataset, DatasetFile, DatasetLink, DatasetVersion
from hub.security import Viewer

router = APIRouter(tags=["Catalogue"])

PAGE = 20
SIMILAR, WORDS = 0.3, 5  # "did you mean": pg_trgm similarity, query words looked at
OPEN = ("CC-BY-4.0", "CC-BY-SA-4.0", "CC0-1.0", "ODbL-1.0")  # the Open Definition's
FACETS = ("category", "access", "format", "organisation", "country", "year", "licence")
ENGLISH: ColumnElement[Any] = literal_column("'english'::regconfig")
EMPTY: ColumnElement[Any] = literal_column("'[]'::jsonb")
STRINGS: ColumnElement[Any] = literal_column("'[\"string\"]'::jsonb")
START, STOP = "\x01", "\x02"  # snippet marks, swapped for <mark> after escaping
Conditions = list[ColumnElement[bool]]
Found = tuple[UUID, bool, bool, int, int, str]  # version, title, description, columns, of, snippet


class SearchQuery(BaseModel):
    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""  # websearch
    category: UUID | None = None
    access: AccessLevel | None = None
    format: str | None = Field(default=None, max_length=20)
    organisation: UUID | None = None
    country: Country | None = None
    year: int | None = Field(default=None, ge=1900, le=2100)
    licence: Licence | None = None
    open_licence: bool = False
    page: int = Field(default=1, ge=1, le=500)


class Hit(BaseModel):
    dataset: DatasetOut
    matched: list[str]  # where the words were found, such as "title" or "3 of 42 columns"
    snippet: str | None  # escaped HTML, with <mark> around the matches


class SearchOut(BaseModel):
    total: int
    hits: list[Hit]
    facets: dict[str, dict[str, int]]  # value -> count; ids for category and organisation
    did_you_mean: str | None = None


def _one(value: ColumnElement[Any] | str) -> ColumnElement[Any]:
    return func.jsonb_build_array(cast(value, Text) if isinstance(value, str) else value)


def _documents(w: Who) -> Subquery:
    """One row per dataset the caller may see: its text and its facet values as JSON arrays."""
    newest = (
        select(DatasetVersion.id)
        .where(DatasetVersion.status.in_(RELEASED))
        .ext(distinct_on(DatasetVersion.dataset_id))
        .order_by(
            DatasetVersion.dataset_id, DatasetVersion.major.desc(), DatasetVersion.minor.desc()
        )
    )
    files = DatasetFile.version_id == DatasetVersion.id
    tables = select(func.coalesce(func.jsonb_agg(DatasetFile.tables), EMPTY)).where(files)
    shown = case((profile(w), tables.scalar_subquery()), else_=EMPTY)

    def found(path: str) -> ColumnElement[Any]:
        return func.jsonb_path_query_array(shown, literal_column(f"'$[*][*].{path}'::jsonpath"))

    extension = func.lower(func.substring(DatasetFile.name, r"\.(\w+)$"))
    formats = select(func.coalesce(func.jsonb_agg(extension.distinct()), EMPTY)).where(files)
    kinds = select(func.coalesce(func.jsonb_agg(DatasetLink.kind.distinct()), EMPTY)).where(
        DatasetLink.version_id == DatasetVersion.id
    )
    document = DatasetVersion.document
    return (
        select(
            DatasetVersion.id.label("version_id"),
            Dataset.created_at,
            func.coalesce(document["title"].astext, "").label("title"),
            func.coalesce(document["description"].astext, "").label("description"),
            found("columns[*].name").label("columns"),
            found("table_schema.fields[*].title")
            .op("||")(found("table_schema.fields[*].description"))
            .label("labels"),
            _one(document["category_id"]).label("category"),
            _one(document["access_level"]).label("access"),
            formats.scalar_subquery().op("||")(kinds.scalar_subquery()).label("format"),
            _one(cast(Dataset.organisation_id, Text)).label("organisation"),
            func.coalesce(document["countries"], EMPTY).label("country"),
            _one(func.left(document["issue_date"].astext, 4)).label("year"),
            _one(document["licence"]).label("licence"),
        )
        .join(DatasetVersion)
        .where(DatasetVersion.id.in_(newest), record(w))
        .subquery()
    )


def _filters(d: Subquery, params: SearchQuery) -> Conditions:
    chosen = {f: v for f in FACETS if (v := getattr(params, f))}
    conditions: Conditions = [d.c[f].op("@>")(_one(str(v))) for f, v in chosen.items()]
    if params.open_licence:
        conditions.append(or_(*(d.c.licence.op("@>")(_one(x)) for x in OPEN)))
    return conditions


def _text(d: Subquery) -> ColumnElement[Any]:
    def weighted(vector: ColumnElement[Any], weight: str) -> ColumnElement[Any]:
        return func.setweight(vector, literal_column(f"'{weight}'"))

    labels = func.jsonb_to_tsvector(ENGLISH, d.c.columns.op("||")(d.c.labels), STRINGS)
    return (
        weighted(func.to_tsvector(ENGLISH, d.c.title), "A")
        .op("||")(weighted(func.to_tsvector(ENGLISH, d.c.description), "B"))
        .op("||")(weighted(labels, "D"))
    )


def _matches(text: ColumnElement[Any], words: ColumnElement[Any]) -> ColumnElement[bool]:
    return func.to_tsvector(ENGLISH, text).op("@@")(words)


def _hits(db: Session, d: Subquery, conditions: Conditions, params: SearchQuery) -> list[Found]:
    words = func.websearch_to_tsquery(ENGLISH, params.q)
    column = func.jsonb_array_elements_text(d.c.columns).table_valued("value")
    found_in = select(func.count()).select_from(column).where(_matches(column.c.value, words))
    options = f"StartSel={START}, StopSel={STOP}, MaxFragments=2, MaxWords=30, MinWords=10"
    query = (
        select(
            d.c.version_id,
            _matches(d.c.title, words),
            _matches(d.c.description, words),
            found_in.scalar_subquery(),
            func.jsonb_array_length(d.c.columns),
            func.ts_headline(ENGLISH, d.c.description, words, options),
        )
        .where(*conditions)
        .order_by(func.ts_rank(_text(d), words).desc(), d.c.created_at.desc())
        .limit(PAGE)
        .offset((params.page - 1) * PAGE)
    )
    return list(db.execute(query).all())


def _hit(row: Found, out: DatasetOut, *, searched: bool) -> Hit:
    _, title, description, columns, of, snippet = row
    if not searched:
        return Hit(dataset=out, matched=[], snippet=None)
    matched = [*(["title"] if title else []), *(["description"] if description else [])]
    matched += [f"{columns} of {of} columns"] if columns else []
    marked = html.escape(snippet).replace(START, "<mark>").replace(STOP, "</mark>")
    return Hit(dataset=out, matched=matched, snippet=marked if START in snippet else None)


def _facets(db: Session, d: Subquery, conditions: Conditions) -> dict[str, dict[str, int]]:
    counts: dict[str, dict[str, int]] = {}
    for facet in FACETS:
        value = func.jsonb_array_elements_text(d.c[facet]).table_valued("value")
        query = (
            select(value.c.value, func.count())
            .select_from(d)
            .join(value, true())
            .where(*conditions, value.c.value.is_not(None))
            .group_by(value.c.value)
        )
        counts[facet] = dict(db.execute(query).all())
    return counts


def _run(db: Session, w: Who, params: SearchQuery) -> SearchOut:
    d = _documents(w)
    conditions = _filters(d, params)
    if params.q:
        conditions.append(_text(d).op("@@")(func.websearch_to_tsquery(ENGLISH, params.q)))
    total = db.scalar(select(func.count()).select_from(d).where(*conditions)) or 0
    rows = _hits(db, d, conditions, params)
    outs = records(db, w, [row[0] for row in rows])
    return SearchOut(
        total=total,
        hits=[_hit(row, out, searched=bool(params.q)) for row, out in zip(rows, outs, strict=True)],
        facets=_facets(db, d, conditions),
    )


def _suggest(db: Session, w: Who, params: SearchQuery) -> str | None:
    """Each query word swapped for the closest word in what the caller may see, or None."""
    d = _documents(w)
    text = func.concat_ws(" ", d.c.title, d.c.description, cast(d.c.columns, Text))
    known = (
        func.regexp_split_to_table(func.lower(text), "[^[:alnum:]]+")
        .table_valued("word")
        .render_derived()
    )

    def closest(match: re.Match[str]) -> str:
        word = match.group().lower()
        near = func.similarity(known.c.word, word)
        query = select(known.c.word).select_from(d).join(known, true())
        query = query.where(*_filters(d, params), near > SIMILAR).order_by(near.desc())
        return db.scalar(query.limit(1)) or word

    suggestion = re.sub(r"\w+", closest, params.q.lower(), count=WORDS)
    return suggestion if suggestion != params.q.lower() else None


def find(db: Session, w: Who, params: SearchQuery) -> SearchOut:
    found = _run(db, w, params)
    if found.total or not params.q or (better := _suggest(db, w, params)) is None:
        return found
    found = _run(db, w, params.model_copy(update={"q": better}))
    return found.model_copy(update={"did_you_mean": better})


@router.get("/search")
def search_datasets(params: Annotated[SearchQuery, Query()], viewer: Viewer, db: DB) -> SearchOut:
    """Without `q`, lists every dataset the caller may see, newest first."""
    return find(db, who(db, viewer), params)
