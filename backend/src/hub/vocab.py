"""Vocabulary search for the portal's pickers: AGROVOC subjects from FAO's public search, in
English, and terminag variables for the data dictionary. Signed-in callers only: it is for
people describing data, and it keeps the API from being an open proxy to FAO. Subjects are not
required, so FAO being down blocks no submission.

ponytail: FAO is asked once per new query (cached in memory); keep a local AGROVOC copy if FAO
turns out slow or unreliable.
"""

import json
import re
from functools import lru_cache
from typing import Annotated
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from hub.metadata import AGROVOC
from hub.security import Caller
from hub.settings import settings
from hub.terminag import Term, terms_in

router = APIRouter(prefix="/vocab", tags=["Vocabularies"])

SEARCH = "https://agrovoc.fao.org/browse/rest/v1/agrovoc/search"
HITS = 20
SECONDS = 5
Words = Annotated[str, Query(min_length=2, max_length=100, description="What to look for")]


class Concept(BaseModel):
    uri: str  # an AGROVOC concept, for Metadata.subjects
    label: str
    also: str | None  # the other name that matched, e.g. "corn" for maize


def _concept(hit: dict[str, object]) -> list[Concept]:
    """FAO's reply is outside data: only a concept URI and a label get through."""
    uri, label = hit.get("uri"), hit.get("prefLabel")
    if not (isinstance(uri, str) and re.match(AGROVOC, uri) and isinstance(label, str)):
        return []
    also = hit.get("altLabel")
    return [Concept(uri=uri, label=label, also=also if isinstance(also, str) else None)]


@lru_cache(maxsize=1024)
def _agrovoc(words: str) -> tuple[Concept, ...]:
    query = urlencode({"query": f"{words}*", "lang": "en", "maxhits": HITS})
    with urlopen(f"{SEARCH}?{query}", timeout=SECONDS) as reply:  # noqa: S310  # fixed https
        hits = json.load(reply)["results"]
    return tuple(c for hit in hits[:HITS] for c in _concept(hit))


@router.get("/agrovoc")
def search_agrovoc(q: Words, _: Caller) -> list[Concept]:
    """AGROVOC concepts whose English name starts with q, for a dataset's subjects."""
    try:
        return list(_agrovoc(q.strip().lower()))
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        raise HTTPException(503, "vocabulary_unavailable") from error


@router.get("/terminag")
def search_terminag(q: Words, _: Caller) -> list[Term]:
    """Terminag variables whose name or description holds every word of q, name matches first:
    a column's standard name, unit and ontology term."""
    folder = settings().terminag_dir
    if folder is None:
        raise HTTPException(503, "vocabulary_unavailable")  # not set up on this server
    words = q.lower().split()
    found = [
        t
        for t in terms_in(folder).values()
        if all(w in f"{t.name.replace('_', ' ')} {t.description or ''}".lower() for w in words)
    ]
    found.sort(key=lambda t: (not all(w in t.name for w in words), t.name))
    return found[:HITS]
