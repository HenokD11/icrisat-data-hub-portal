"""Metadata export (plan M10): schema.org JSON-LD for each dataset page, and a sitemap of the
datasets anyone may read. Croissant (hub.croissant) and DCAT (hub.dcat) build on these helpers.

ponytail: the sitemap stops at 50,000 datasets.
"""

from urllib.parse import quote
from xml.sax.saxutils import escape

import pycountry
from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from hub.authz import ANONYMOUS, current, data, reads, who
from hub.datasets import dataset_out, files_of, label, page_url
from hub.db import DB
from hub.gates import Visible
from hub.metadata import BoundingBox, Metadata
from hub.models import Dataset, DatasetVersion, Organisation
from hub.parquet import kind_of
from hub.security import Viewer
from hub.settings import settings

router = APIRouter(tags=["Export"])

JsonLd = dict[str, object]
MEDIA = {
    "csv": "text/csv",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xls": "application/vnd.ms-excel",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
ACCESS = {
    "open": "Open to anyone.",
    "cgiar": "For staff of CGIAR centres; others may request access.",
    "organisation": "For members of the publishing organisation; others may request access.",
    "restricted": "On request to the dataset's owner.",
}


def media_type(name: str) -> str:
    return MEDIA.get(kind_of(name), "application/octet-stream")


def licence_url(licence: str) -> str:
    """The SPDX page of a licence (DCAT names the licence itself, without `.html`)."""
    return f"https://spdx.org/licenses/{licence}.html"


def _place(m: Metadata) -> list[JsonLd]:
    places: list[JsonLd] = []
    for code in m.countries:
        country = pycountry.countries.get(alpha_2=code)
        places.append({"@type": "Country", "name": country.name if country else code})
    if isinstance(m.place, BoundingBox):
        box = f"{m.place.south} {m.place.west} {m.place.north} {m.place.east}"
        places.append({"@type": "Place", "geo": {"@type": "GeoShape", "box": box}})
    elif m.place:
        places.append({"@type": "Place", "name": m.place.name})
    return places


def common(db: Session, dataset: Dataset, version: DatasetVersion) -> JsonLd:
    """What schema.org and Croissant share; empty values are left out."""
    m = Metadata.model_validate(version.document)
    organisation = db.get_one(Organisation, dataset.organisation_id)
    when = [str(d) for d in (m.start_date, m.end_date) if d]
    document: JsonLd = {
        "name": m.title,
        "description": (m.description or "")[:5000],
        "url": page_url(dataset),
        "identifier": page_url(dataset),
        "datePublished": str(m.issue_date) if m.issue_date else None,
        "dateModified": version.updated_at.date().isoformat(),
        "license": licence_url(m.licence) if m.licence else None,
        "isAccessibleForFree": True,
        "conditionsOfAccess": m.access_conditions or ACCESS.get(m.access_level or ""),
        "creator": [
            {"@type": "Person", "name": p.name}
            | ({"sameAs": f"https://orcid.org/{p.orcid}"} if p.orcid else {})
            for p in m.authors
        ],
        "publisher": {"@type": "Organization", "name": organisation.name},
        "keywords": [s.label for s in m.subjects],  # AGROVOC names
        "inLanguage": list(m.languages),
        "spatialCoverage": _place(m),
        "temporalCoverage": "/".join(when) if when else None,
    }
    return {k: v for k, v in document.items() if v not in (None, "", [])}


def content_url(dataset: Dataset, name: str) -> str:
    return f"{settings().public_url}/api/v1/datasets/{dataset.id}/files/{quote(name)}/content"


@router.get("/datasets/{dataset_id}/jsonld")
def get_jsonld(visible: Visible, viewer: Viewer, db: DB) -> JSONResponse:
    """schema.org Dataset, for the dataset page and search engines; each file's address only for
    callers who may download it."""
    dataset, version = visible
    download = version.id in reads(db, who(db, viewer), [version], data)
    files = [
        {
            "@type": "DataDownload",
            "name": f.name,
            "encodingFormat": media_type(f.name),
            "contentSize": f"{f.size} B",
        }
        | ({"contentUrl": content_url(dataset, f.name)} if download else {})
        for f in files_of(db, version)
    ]
    document = {"@context": "https://schema.org/", "@type": "Dataset"}
    document |= common(db, dataset, version) | {"version": label(version), "distribution": files}
    document["creditText"] = dataset_out(db, dataset, version).citation
    return JSONResponse(document, media_type="application/ld+json")


@router.get("/sitemap.xml")
def get_sitemap(db: DB) -> Response:
    """Pages of the datasets anyone may read, with when each last changed."""
    query = (
        select(Dataset, func.max(DatasetVersion.updated_at))
        .join(DatasetVersion)
        .where(data(ANONYMOUS), current())
        .group_by(Dataset.id)
        .limit(50_000)
    )
    urls = "".join(
        f"<url><loc>{escape(page_url(d))}</loc><lastmod>{at.date()}</lastmod></url>"
        for d, at in db.execute(query)
    )
    body = f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>'
    return Response(body, media_type="application/xml")
