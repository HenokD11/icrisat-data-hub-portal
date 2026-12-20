"""DCAT 3 (plan M10): a catalogue of the datasets anyone may read, as JSON-LD, for data portals
and harvesters such as CKAN and data.europa.eu. CI checks it against the DCAT-AP 3 shapes.

Each dataset is its landing page, with its current version and every released version linked
in DCAT 3's version terms, place and time coverage, and its files with size and SHA-256.

ponytail: one document holding every dataset; page it when it outgrows a few thousand.
"""

from uuid import UUID

import pycountry
from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from hub.authz import ANONYMOUS, data
from hub.datasets import files_by_version, grouped, label, page_url
from hub.db import DB
from hub.export import JsonLd, content_url, media_type
from hub.metadata import BoundingBox, Metadata
from hub.models import Dataset, DatasetFile, DatasetVersion
from hub.oai_records import readable
from hub.settings import settings

router = APIRouter(tags=["Export"])

CONTEXT: JsonLd = {
    "dcat": "http://www.w3.org/ns/dcat#",
    "dct": "http://purl.org/dc/terms/",
    "foaf": "http://xmlns.com/foaf/0.1/",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "spdx": "http://spdx.org/rdf/terms#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "dct:issued": {"@type": "xsd:date"},
    "dct:modified": {"@type": "xsd:dateTime"},
    "dcat:startDate": {"@type": "xsd:date"},
    "dcat:endDate": {"@type": "xsd:date"},
    "dcat:bbox": {"@type": "http://www.opengis.net/ont/geosparql#wktLiteral"},
}
EU = "http://publications.europa.eu/resource/authority"


def _agent(name: str) -> JsonLd:
    return {"@type": "foaf:Agent", "foaf:name": name}


# Per dataset, every version anyone may read (oldest first); per version, its files
Batch = tuple[dict[UUID, list[DatasetVersion]], dict[UUID, list[DatasetFile]]]


def _batch(db: Session, found: list[tuple[Dataset, DatasetVersion, str]]) -> Batch:
    """What every dataset in the catalogue needs, in two queries."""
    query = select(DatasetVersion).join(Dataset).where(data(ANONYMOUS))
    query = query.where(Dataset.id.in_([d.id for d, _, _ in found]))
    readable = db.scalars(query.order_by(DatasetVersion.major, DatasetVersion.minor))
    files = files_by_version(db, [v.id for _, v, _ in found])
    return grouped(readable, lambda v: v.dataset_id), files


def _versions(readable: list[DatasetVersion], page: str) -> list[JsonLd]:
    """Every released version anyone may read, with its own title and description, each
    pointing at the one before."""
    versions: list[JsonLd] = []
    for v in readable:
        m = Metadata.model_validate(v.document)
        node: JsonLd = {
            "@id": f"{page}/versions/{label(v)}",
            "@type": "dcat:Dataset",
            "dct:title": m.title,
            "dct:description": m.description,
            "dcat:version": label(v),
        }
        versions.append(
            node | ({"dcat:previousVersion": {"@id": versions[-1]["@id"]}} if versions else {})
        )
    return versions


def _coverage(m: Metadata) -> JsonLd:
    places: list[JsonLd] = [
        {"@id": f"{EU}/country/{c.alpha_3}", "@type": "dct:Location"}
        for code in m.countries
        if (c := pycountry.countries.get(alpha_2=code))
    ]
    if isinstance(m.place, BoundingBox):
        w, s, e, n = m.place.west, m.place.south, m.place.east, m.place.north
        wkt = f"POLYGON(({w} {s}, {e} {s}, {e} {n}, {w} {n}, {w} {s}))"
        places.append({"@type": "dct:Location", "dcat:bbox": wkt})
    dates = {"dcat:startDate": m.start_date, "dcat:endDate": m.end_date}
    period = {k: str(d) for k, d in dates.items() if d}
    coverage: JsonLd = {"dct:spatial": places}
    if period:
        coverage["dct:temporal"] = {"@type": "dct:PeriodOfTime", **period}
    return coverage


def _distribution(dataset: Dataset, file: DatasetFile, licence: JsonLd) -> JsonLd:
    url = {"@id": content_url(dataset, file.name)}
    media = media_type(file.name)
    algorithm = {"@id": "spdx:checksumAlgorithm_sha256", "@type": "spdx:ChecksumAlgorithm"}
    return {
        "@type": "dcat:Distribution",
        "dct:title": file.name,
        "dcat:accessURL": url,
        "dcat:downloadURL": url,
        "dcat:mediaType": {
            "@id": f"https://www.iana.org/assignments/media-types/{media}",
            "@type": "dct:MediaType",
        },
        "dcat:byteSize": {"@value": str(file.size), "@type": "xsd:nonNegativeInteger"},
        "dct:license": licence,
        "spdx:checksum": {
            "@type": "spdx:Checksum",
            "spdx:algorithm": algorithm,
            "spdx:checksumValue": {"@value": file.sha256, "@type": "xsd:hexBinary"},
        },
    }


def _dataset(dataset: Dataset, version: DatasetVersion, publisher: str, batch: Batch) -> JsonLd:
    m = Metadata.model_validate(version.document)
    page = page_url(dataset)
    licence: JsonLd = {
        "@id": f"https://spdx.org/licenses/{m.licence}",
        "@type": "dct:LicenseDocument",
    }
    versions = _versions(batch[0][dataset.id], page)
    node: JsonLd = {
        "@id": page,
        "@type": "dcat:Dataset",
        "dct:identifier": page,
        "dct:title": m.title,
        "dct:description": m.description,
        "dcat:landingPage": {"@id": page, "@type": "foaf:Document"},
        "dct:issued": str(m.issue_date) if m.issue_date else None,
        "dct:modified": version.updated_at.isoformat(),
        "dct:publisher": _agent(publisher),
        "dct:creator": [
            ({"@id": f"https://orcid.org/{p.orcid}"} if p.orcid else {})
            | {"@type": ["foaf:Person", "foaf:Agent"], "foaf:name": p.name}
            for p in m.authors
        ],
        "dct:license": licence,
        "dct:accessRights": {"@id": f"{EU}/access-right/PUBLIC", "@type": "dct:RightsStatement"},
        "dct:subject": [
            {"@id": s.uri, "@type": "skos:Concept", "skos:prefLabel": s.label} for s in m.subjects
        ],
        "dct:language": [
            {"@id": f"http://lexvo.org/id/iso639-3/{code}", "@type": "dct:LinguisticSystem"}
            for code in m.languages
        ],
        "dcat:version": label(version),
        "dcat:hasCurrentVersion": {"@id": f"{page}/versions/{label(version)}"},
        "dcat:hasVersion": versions,
        "dcat:distribution": [_distribution(dataset, f, licence) for f in batch[1][version.id]],
    }
    return {k: v for k, v in (node | _coverage(m)).items() if v not in (None, [])}


@router.get("/dcat")
def get_dcat_catalog(db: DB) -> JSONResponse:
    """The DCAT 3 catalogue: every dataset anyone may read, at its latest such version."""
    hub = settings().public_url
    found = list(readable(db).values())
    batch = _batch(db, found)
    document: JsonLd = {
        "@context": CONTEXT,
        "@id": f"{hub}/api/v1/dcat",
        "@type": "dcat:Catalog",
        "dct:title": "ICRISAT Data Hub",
        "dct:description": "Datasets from ICRISAT and its partners that anyone may read.",
        "dct:publisher": _agent("ICRISAT"),
        "foaf:homepage": {"@id": hub, "@type": "foaf:Document"},
        "dcat:dataset": [_dataset(d, v, name, batch) for d, v, name in found],
    }
    return JSONResponse(document, media_type="application/ld+json")
