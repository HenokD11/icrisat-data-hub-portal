"""OAI-PMH 2.0 (plan M10), so CGSpace and other repositories can harvest the hub.

Formats: `oai_dc`, and DSpace's `dim` carrying CG Core fields named as CGSpace names them
(CGSpace's own `qdc` carries only title, creator and identifier). A dataset is harvested once
anyone may read it; if it is later withdrawn or restricted it is reported as deleted.
No sets. Lists page by (datestamp, id), so a record that changes mid-harvest is never skipped.

Setting or lifting an embargo moves the datestamp (from the audit log), so an incremental
harvest sees the change.
"""

from collections.abc import Callable, Sequence
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, NamedTuple
from urllib.parse import parse_qsl
from uuid import UUID
from xml.etree.ElementTree import Element, SubElement, tostring

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from sqlalchemy import func, select, tuple_
from sqlalchemy.orm import Session

from hub.db import DB
from hub.oai_records import FORMATS, OAI, XSI, datestamp, harvested, host, readable, record
from hub.settings import settings

router = APIRouter(tags=["Export"])

LISTS = {"metadataPrefix", "from", "until", "set", "resumptionToken"}
ALLOWED = {
    "Identify": set[str](),
    "ListMetadataFormats": {"identifier"},
    "ListSets": {"resumptionToken"},
    "GetRecord": {"identifier", "metadataPrefix"},
    "ListIdentifiers": LISTS,
    "ListRecords": LISTS,
}
PAGE = 100
Arguments = dict[str, str]


class OaiError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class Window(NamedTuple):
    prefix: str
    start: str  # from and until as given, for the next resumption token
    end: str
    lower: datetime = datetime.min.replace(tzinfo=UTC)
    upper: datetime = datetime.max.replace(tzinfo=UTC)  # exclusive
    after: tuple[datetime, UUID] = (datetime.min.replace(tzinfo=UTC), UUID(int=0))


def _format(prefix: str | None) -> str:
    if prefix is None:
        raise OaiError("badArgument", "metadataPrefix is required")
    if prefix not in FORMATS:
        raise OaiError("cannotDisseminateFormat", f"formats: {', '.join(FORMATS)}")
    return prefix


def _bound(value: str, *, until: bool) -> datetime:
    """A from or until argument; until becomes the exclusive end of its day or second."""
    try:
        if len(value) == len("YYYY-MM-DD"):
            day = datetime.combine(date.fromisoformat(value), time(), UTC)
            return day + timedelta(days=1) if until else day
        moment = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        return moment + timedelta(seconds=1) if until else moment
    except OverflowError:  # until the end of 9999-12-31: no end
        return datetime.max.replace(tzinfo=UTC)
    except ValueError:
        raise OaiError("badArgument", f"not a UTC datestamp: {value}") from None


def _window(prefix: str | None, start: str, end: str) -> Window:
    if start and end and len(start) != len(end):
        raise OaiError("badArgument", "from and until must have the same granularity")
    w = Window(_format(prefix), start, end)
    lower = _bound(start, until=False) if start else w.lower
    return w._replace(lower=lower, upper=_bound(end, until=True) if end else w.upper)


def _resume(token: str) -> Window:
    try:
        prefix, start, end, stamp, last = token.split("|")
        after = (datetime.fromisoformat(stamp), UUID(last))
        return _window(prefix, start, end)._replace(after=after)
    except (ValueError, OaiError):
        raise OaiError("badResumptionToken", "the resumption token is not valid") from None


def _requested(args: Arguments) -> Window:
    if token := args.get("resumptionToken"):
        if len(args) > 1:
            raise OaiError("badArgument", "resumptionToken must be the only argument")
        return _resume(token)
    if "set" in args:
        raise OaiError("noSetHierarchy", "the hub has no sets")
    return _window(args.get("metadataPrefix"), args.get("from", ""), args.get("until", ""))


def _list(db: Session, args: Arguments, *, records: bool) -> Element:
    w, h = _requested(args), harvested()
    query = select(h.c.dataset_id, h.c.stamp).where(
        h.c.stamp >= w.lower, h.c.stamp < w.upper, tuple_(h.c.stamp, h.c.dataset_id) > w.after
    )
    rows = [
        (i, s) for i, s in db.execute(query.order_by(h.c.stamp, h.c.dataset_id).limit(PAGE + 1))
    ]
    if not rows:
        raise OaiError("noRecordsMatch", "no records match")
    page, more = rows[:PAGE], len(rows) > PAGE
    found = readable(db, [i for i, _ in page])
    out = Element("ListRecords" if records else "ListIdentifiers")
    out.extend(record(w.prefix if records else None, row, found) for row in page)
    if more or "resumptionToken" in args:  # an empty token ends a resumed list
        last, stamp = page[-1]
        token = "|".join((w.prefix, w.start, w.end, stamp.isoformat(), str(last)))
        SubElement(out, "resumptionToken").text = token if more else None
    return out


def _item(db: Session, identifier: str | None) -> tuple[UUID, datetime]:
    known = f"oai:{host()}:"
    h = harvested()
    try:
        dataset_id = UUID(identifier.removeprefix(known)) if identifier else None
    except ValueError:
        dataset_id = None
    query = select(h.c.dataset_id, h.c.stamp).where(h.c.dataset_id == dataset_id)
    if not (identifier or "").startswith(known) or (row := db.execute(query).first()) is None:
        raise OaiError("idDoesNotExist", f"no record {identifier}")
    return row[0], row[1]


def _children(parent: Element, pairs: Sequence[tuple[str, str]]) -> Element:
    for tag, text in pairs:
        SubElement(parent, tag).text = text
    return parent


def _base() -> str:
    return f"{settings().public_url}/api/v1/oai"


def _identify(db: Session, _: Arguments) -> Element:
    earliest = db.scalar(select(func.min(harvested().c.stamp))) or datetime.now(UTC)
    return _children(
        Element("Identify"),
        [
            ("repositoryName", "ICRISAT Data Hub"),
            ("baseURL", _base()),
            ("protocolVersion", "2.0"),
            ("adminEmail", settings().admin_email),
            ("earliestDatestamp", datestamp(earliest)),
            ("deletedRecord", "transient"),
            ("granularity", "YYYY-MM-DDThh:mm:ssZ"),
        ],
    )


def _formats(db: Session, args: Arguments) -> Element:
    if "identifier" in args:
        _item(db, args["identifier"])
    out = Element("ListMetadataFormats")
    for prefix, (namespace, schema) in FORMATS.items():
        pairs = [("metadataPrefix", prefix), ("schema", schema), ("metadataNamespace", namespace)]
        _children(SubElement(out, "metadataFormat"), pairs)
    return out


def _get_record(db: Session, args: Arguments) -> Element:
    prefix = _format(args.get("metadataPrefix"))
    row = _item(db, args.get("identifier"))
    out = Element("GetRecord")
    out.append(record(prefix, row, readable(db, [row[0]])))
    return out


def _no_sets(_db: Session, _args: Arguments) -> Element:
    raise OaiError("noSetHierarchy", "the hub has no sets")


VERBS: dict[str, Callable[[Session, Arguments], Element]] = {
    "Identify": _identify,
    "ListMetadataFormats": _formats,
    "ListSets": _no_sets,
    "GetRecord": _get_record,
    "ListIdentifiers": lambda db, args: _list(db, args, records=False),
    "ListRecords": lambda db, args: _list(db, args, records=True),
}


async def _pairs(request: Request) -> list[tuple[str, str]]:
    """The arguments of a GET, or of a form-encoded POST, as the protocol allows both."""
    raw = (await request.body()).decode(errors="replace") if request.method == "POST" else None
    return parse_qsl(raw if raw is not None else request.url.query, keep_blank_values=True)


def _parse(pairs: list[tuple[str, str]]) -> tuple[str, Arguments]:
    args = dict(pairs)
    verb = args.pop("verb", "")
    if verb not in ALLOWED or [k for k, _ in pairs].count("verb") > 1:
        raise OaiError("badVerb", "not a legal OAI-PMH verb")
    if len(args) + 1 != len(pairs) or not args.keys() <= ALLOWED[verb]:
        raise OaiError("badArgument", "a repeated or unknown argument")
    return verb, args


@router.get("/oai", response_class=Response, operation_id="get_oai")
@router.post("/oai", response_class=Response, operation_id="post_oai")  # one id per method
def oai(pairs: Annotated[list[tuple[str, str]], Depends(_pairs)], db: DB) -> Response:
    """The OAI-PMH 2.0 base URL; errors are OAI-PMH errors, never HTTP ones."""
    root = Element("OAI-PMH", {"xmlns": OAI, XSI: f"{OAI} {OAI}OAI-PMH.xsd"})
    _children(root, [("responseDate", datestamp(datetime.now(UTC))), ("request", _base())])
    try:
        verb, args = _parse(pairs)
        root.append(VERBS[verb](db, args))
        root[1].attrib.update(verb=verb, **args)  # echoed only for a request without errors
    except OaiError as error:
        SubElement(root, "error", code=error.code).text = str(error)
    body = tostring(root, encoding="utf-8", xml_declaration=True)
    return Response(body, media_type="text/xml; charset=utf-8")
