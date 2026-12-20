"""Croissant 1.1 (plan M10) with the responsible-AI fields, for machine-learning tools. CSV files
are described as they are; the tables of Excel and Word files through their Parquet copies.
A copy's SHA-256 is computed once per process (while the copy is unchanged), after the database
session is committed.
"""

import hashlib
from functools import lru_cache
from pathlib import Path

import duckdb
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from hub.datasets import dataset_out, files_of
from hub.db import DB
from hub.describe import TableOut
from hub.export import JsonLd, common, content_url, media_type
from hub.gates import Profiled
from hub.metadata import Metadata, PersonalData
from hub.models import Dataset, DatasetFile
from hub.parquet import copies_of, kind_of, tables_of
from hub.query import sql_names

router = APIRouter(tags=["Export"])

TYPES = {"integer": "sc:Integer", "number": "sc:Float", "date": "sc:Date", "string": "sc:Text"}
CROISSANT = "http://mlcommons.org/croissant/1.1"
CONTEXT: JsonLd = {
    "@language": "en",
    "@vocab": "https://schema.org/",
    "sc": "https://schema.org/",
    "cr": "http://mlcommons.org/croissant/",
    "rai": "http://mlcommons.org/croissant/RAI/",
    "dct": "http://purl.org/dc/terms/",
    "citeAs": "cr:citeAs",
    "column": "cr:column",
    "conformsTo": "dct:conformsTo",
    "data": {"@id": "cr:data", "@type": "@json"},
    "dataType": {"@id": "cr:dataType", "@type": "@vocab"},
    "examples": {"@id": "cr:examples", "@type": "@json"},
    "extract": "cr:extract",
    "field": "cr:field",
    "fileObject": "cr:fileObject",
    "fileSet": "cr:fileSet",
    "md5": "cr:md5",
    "recordSet": "cr:recordSet",
    "references": "cr:references",
    "source": "cr:source",
    "subField": "cr:subField",
    "transform": "cr:transform",
    **{
        key: f"cr:{key}"
        for key in (
            "equivalentProperty",
            "fileProperty",
            "format",
            "includes",
            "isLiveDataset",
            "jsonPath",
            "key",
            "parentField",
            "path",
            "regex",
            "repeated",
            "replace",
            "samplingRate",
            "separator",
        )
    },
}  # the standard Croissant context, which mlcroissant compares key by key


def _record_set(set_id: str, source: str, table: TableOut) -> JsonLd:
    fields = [
        {
            "@type": "cr:Field",
            "@id": f"{set_id}/{f.name}",
            "name": f.name,
            "description": f.description or f.title or f.name,
            "dataType": TYPES[f.type],
            "source": {"fileObject": {"@id": source}, "extract": {"column": f.name}},
        }
        for f in table.table_schema.fields
    ]
    return {"@type": "cr:RecordSet", "@id": set_id, "name": set_id, "field": fields}


@lru_cache(maxsize=10_000)
def _sha256(copy: tuple[Path, int]) -> str:
    """A copy's SHA-256, keyed by (path, modification time): a remade copy is hashed again."""
    with copy[0].open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def _file(
    dataset: Dataset, file: DatasetFile, names: list[str]
) -> tuple[list[JsonLd], list[JsonLd]]:
    """The file's FileObjects and record sets. A CSV is read as it is; every table of any other
    file is read from its Parquet copy, which is listed too."""
    original: JsonLd = {
        "@type": "cr:FileObject",
        "@id": file.name,
        "name": file.name,
        "contentUrl": content_url(dataset, file.name),
        "contentSize": f"{file.size} B",
        "encodingFormat": media_type(file.name),
        "sha256": file.sha256,
    }
    tables = tables_of(file)
    if kind_of(file.name) == "csv":
        sets = [_record_set(names[0], file.name, t) for t in tables[:1]]
        return [original], sets
    paths = copies_of(file)
    objects: list[JsonLd] = [original]
    sets: list[JsonLd] = []
    for i, (table, path, name) in enumerate(zip(tables, paths, names, strict=True)):
        copy_id = f"{file.name}/{i}.parquet"
        objects.append(
            {
                "@type": "cr:FileObject",
                "@id": copy_id,
                "name": f"{Path(file.name).stem}.{i}.parquet",
                "contentUrl": content_url(dataset, file.name).removesuffix("/content")
                + f"/tables/{i}/parquet",
                "encodingFormat": "application/x-parquet",
                "sha256": _sha256((path, path.stat().st_mtime_ns)),
            }
        )
        sets.append(_record_set(name, copy_id, table))
    return objects, sets


def _responsible(m: Metadata) -> JsonLd:
    """Croissant's responsible-AI fields, from what the owner wrote."""
    answer = m.personal_data
    personal = (
        f"Personal data, collected with consent for: {answer.consent_scope}"
        if isinstance(answer, PersonalData)
        else "The owner declares no personal data."
        if answer
        else None
    )
    found: JsonLd = {
        "rai:dataCollection": m.collection,
        "rai:dataLimitations": m.limitations,
        "rai:dataBiases": m.biases,
        "rai:dataUseCases": m.intended_uses,
        "rai:personalSensitiveInformation": personal,
    }
    return {k: v for k, v in found.items() if v}


@router.get("/datasets/{dataset_id}/croissant")
def get_croissant(profiled: Profiled, db: DB) -> JSONResponse:
    """Croissant 1.1, for machine-learning tools. It names every column, so it needs the same
    access as the file profiles."""
    dataset, version, _ = profiled
    files = files_of(db, version)
    every = sql_names(files)
    document = {"@context": CONTEXT, "@type": "sc:Dataset", "conformsTo": CROISSANT}
    document |= common(db, dataset, version) | {
        "version": f"{version.major}.{version.minor}.0",
        "citeAs": dataset_out(db, dataset, version).citation,
    }
    responsible = _responsible(Metadata.model_validate(version.document))
    db.expire_on_commit = False  # the files are read below from what is loaded
    db.commit()  # copies may be made and hashed below; hold no connection meanwhile
    try:
        found = [_file(dataset, f, names) for f, names in zip(files, every, strict=True)]
    except duckdb.OutOfMemoryException as error:
        raise HTTPException(422, "too_big") from error
    document |= {
        "distribution": [o for objects, _ in found for o in objects],
        "recordSet": [s for _, sets in found for s in sets],
    } | responsible
    return JSONResponse(document, media_type=f'application/ld+json; profile="{CROISSANT}"')
