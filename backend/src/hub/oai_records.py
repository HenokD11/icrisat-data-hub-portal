"""OAI-PMH records (plan M10): which datasets are harvested, their headers, and their metadata as
CG Core fields named as CGSpace names them, written as DSpace's `dim` format or mapped to simple
Dublin Core (`oai_dc`) as DSpace's crosswalk does."""

from collections.abc import Sequence
from datetime import UTC, datetime
from urllib.parse import urlsplit
from uuid import UUID
from xml.etree.ElementTree import Element, SubElement, register_namespace

import pycountry
from sqlalchemy import ColumnElement, String, Subquery, and_, cast, exists, func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from hub import audit
from hub.authz import ANONYMOUS, RELEASED, current, data
from hub.datasets import citation, page_url
from hub.metadata import Metadata, NamedArea
from hub.models import AuditEvent, Dataset, DatasetFile, DatasetVersion, Organisation
from hub.settings import settings

OAI = "http://www.openarchives.org/OAI/2.0/"
XSI = "{http://www.w3.org/2001/XMLSchema-instance}schemaLocation"
DC = "http://purl.org/dc/elements/1.1/"
FORMATS = {  # prefix: (namespace, schema)
    "oai_dc": ("http://www.openarchives.org/OAI/2.0/oai_dc/", f"{OAI}oai_dc.xsd"),
    "dim": ("http://www.dspace.org/xmlns/dspace/dim", "http://www.dspace.org/schema/dim.xsd"),
}
CgField = tuple[str, str, str | None, str]  # mdschema, element, qualifier, value
TO_DC: dict[
    tuple[str, str, str | None], str
] = {  # CG Core field -> Dublin Core element, as DSpace's oai_dc crosswalk does
    ("dc", "title", None): "title",
    ("dc", "contributor", "author"): "creator",
    ("dc", "identifier", "uri"): "identifier",
    ("dcterms", "abstract", None): "description",
    ("dcterms", "issued", None): "date",
    ("dcterms", "type", None): "type",
    ("dcterms", "license", None): "rights",
    ("dcterms", "accessRights", None): "rights",
    ("dcterms", "publisher", None): "publisher",
    ("dcterms", "subject", None): "subject",
    ("dcterms", "language", None): "language",
    ("cg", "coverage", "country"): "coverage",
}
for _prefix, _namespace in (
    ("oai_dc", FORMATS["oai_dc"][0]),
    ("dc", DC),
    ("dim", FORMATS["dim"][0]),
):
    register_namespace(_prefix, _namespace)


def fields(dataset: Dataset, version: DatasetVersion, publisher: str) -> list[CgField]:
    """A released version's metadata as CG Core fields; empty ones are left out."""
    m = Metadata.model_validate(version.document)
    countries = [c for code in m.countries if (c := pycountry.countries.get(alpha_2=code))]
    fields: list[tuple[str, str, str | None, str | None]] = [
        ("dc", "title", None, m.title),
        *(("dc", "contributor", "author", p.name) for p in m.authors),
        *(("cg", "creator", "identifier", f"{p.name}: {p.orcid}") for p in m.authors if p.orcid),
        ("dc", "identifier", "uri", page_url(dataset)),
        ("dcterms", "abstract", None, m.description),
        ("dcterms", "issued", None, str(m.issue_date) if m.issue_date else None),
        ("dcterms", "type", None, m.type),
        ("dcterms", "license", None, m.licence),
        ("dcterms", "accessRights", None, "Open Access"),  # only open datasets are harvested
        ("dcterms", "publisher", None, publisher),
        ("dcterms", "bibliographicCitation", None, citation(dataset, version, m, publisher)),
        *(("dcterms", "subject", None, s.label) for s in m.subjects),  # AGROVOC terms, as CGSpace
        *(("dcterms", "language", None, code) for code in m.languages),  # ISO 639-3
        *(("cg", "coverage", "country", c.name) for c in countries),
        *(("cg", "coverage", "iso3166-alpha2", c.alpha_2) for c in countries),
        ("dcterms", "spatial", None, m.place.name if isinstance(m.place, NamedArea) else None),
        ("cg", "coverage", "start-date", str(m.start_date) if m.start_date else None),
        ("cg", "coverage", "end-date", str(m.end_date) if m.end_date else None),
    ]
    return [(s, e, q, v) for s, e, q, v in fields if v]


def as_xml(prefix: str, found: list[CgField]) -> Element:
    """Fields as an oai_dc or dim metadata element."""
    namespace, schema = FORMATS[prefix]
    tag = f"{{{namespace}}}{'dc' if prefix == 'oai_dc' else 'dim'}"
    root = Element(tag, {XSI: f"{namespace} {schema}"})
    for s, e, q, value in found:
        if prefix == "dim":
            names = {"mdschema": s, "element": e} | ({"qualifier": q} if q else {})
            SubElement(root, f"{{{namespace}}}field", names).text = value
        elif dc := TO_DC.get((s, e, q)):
            SubElement(root, f"{{{DC}}}{dc}").text = value
    return root


Found = dict[UUID, tuple[Dataset, DatasetVersion, str]]  # with its publisher's name


def datestamp(at: datetime) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def host() -> str:
    return urlsplit(settings().public_url).hostname or "localhost"


def _hosted() -> ColumnElement[bool]:
    """The version holds files: datasets of pointers alone are not harvested (plan M6)."""
    return exists().where(DatasetFile.version_id == DatasetVersion.id)


def harvested() -> Subquery:
    """Every dataset ever released while open with files here, with when any of its released
    versions last changed (a draft's edits do not move it)."""
    released = DatasetVersion.status.in_(RELEASED)
    once_open = and_(released, DatasetVersion.document["access_level"].astext == "open", _hosted())
    changed = func.max(DatasetVersion.updated_at).filter(released)
    embargo = (  # set or lifted: the append-only audit log says when
        select(func.max(AuditEvent.at))
        .where(AuditEvent.type == audit.EmbargoChanged.type)
        .where(AuditEvent.data["dataset_id"].astext == cast(DatasetVersion.dataset_id, String))
        .scalar_subquery()
    )
    stamp = func.greatest(changed, embargo).label("stamp")  # greatest ignores NULLs
    query = select(DatasetVersion.dataset_id, stamp).group_by(DatasetVersion.dataset_id)
    return query.having(func.bool_or(once_open)).subquery()


def readable(db: Session, ids: Sequence[UUID] | None = None) -> Found:
    """The latest version of each dataset (of `ids`, or all) that anyone may read."""
    query = (
        select(Dataset, DatasetVersion, Organisation.name)
        .join(DatasetVersion)
        .join(Organisation, Organisation.id == Dataset.organisation_id)
        .where(
            data(ANONYMOUS), current(), _hosted(), *([] if ids is None else [Dataset.id.in_(ids)])
        )
        .order_by(Dataset.id, DatasetVersion.major.desc(), DatasetVersion.minor.desc())
        .ext(distinct_on(Dataset.id))
    )
    return {d.id: (d, v, name) for d, v, name in db.execute(query)}


def record(prefix: str | None, row: tuple[UUID, datetime], found: Found) -> Element:
    """A header alone when prefix is None (ListIdentifiers), else a record."""
    dataset_id, stamp = row
    header = Element("header", {} if dataset_id in found else {"status": "deleted"})
    SubElement(header, "identifier").text = f"oai:{host()}:{dataset_id}"
    SubElement(header, "datestamp").text = datestamp(stamp)
    if prefix is None:
        return header
    record = Element("record")
    record.append(header)
    if dataset_id in found:
        SubElement(record, "metadata").append(as_xml(prefix, fields(*found[dataset_id])))
    return record
