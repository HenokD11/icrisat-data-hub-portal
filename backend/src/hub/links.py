"""External pointers (plan M6): data registered by address, with the same metadata, review and
access levels as files. The record shows a pointer's name, kind and link status; its address
and credential name go only to callers who may read the data.

Run `python -m hub.links` daily (cron or Task Scheduler) to check every web address. Each hop
connects only to the IP address it checked, so a name that turns private (DNS rebinding) is
never reached.
"""

import ipaddress
import logging
import socket
import ssl
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from http.client import HTTPException as BadResponseError
from http.client import HTTPSConnection
from typing import Annotated, Literal
from urllib.parse import SplitResult, urljoin, urlsplit

from fastapi import APIRouter, Depends
from pydantic import AfterValidator, AnyUrl, BaseModel, StringConstraints
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from hub import audit
from hub.datasets import DatasetOut, dataset_out, links_of
from hub.db import DB, engine, get_or_404
from hub.gates import OwnDraft, Reader, still_editable
from hub.models import Dataset, DatasetLink, DatasetVersion
from hub.versions import file_changed

router = APIRouter(prefix="/datasets", tags=["Datasets"])
log = logging.getLogger("hub.links")

HOPS = 5
WEB = ("http", "https")
REDIRECTS = (301, 302, 303, 307, 308)
LinkKind = Literal["api", "file", "database", "stac", "cog", "zarr"]
EnvName = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9_]{0,63}$")]
LinkName = Annotated[str, StringConstraints(pattern=r"^[\w\- .()]{1,100}$")]


def _no_credentials(url: AnyUrl) -> AnyUrl:
    if url.username or url.password:
        raise ValueError("put the credential in secret_env, not in the address")
    return url


class LinkIn(BaseModel):
    kind: LinkKind
    url: Annotated[AnyUrl, AfterValidator(_no_credentials)]
    secret_env: EnvName | None = None  # the environment variable holding a credential


class LinkOut(LinkIn):
    name: str
    status: str
    checked_at: datetime | None


def _checked(host: str | None) -> str | None:
    """The address to connect to, when every address the host resolves to is public."""
    try:
        found = [str(i[4][0]) for i in socket.getaddrinfo(host, None)] if host else []
    except OSError:
        return None
    return found[0] if found and all(ipaddress.ip_address(a).is_global for a in found) else None


class _Pinned(HTTPSConnection):
    """Connects to `ip`, never to a fresh DNS answer; the Host header and the TLS certificate
    are still checked against the name. Plain http when the address is http://."""

    def __init__(self, url: SplitResult, ip: str) -> None:
        self.tls = url.scheme == "https"
        super().__init__(url.hostname or "", url.port or (443 if self.tls else 80), timeout=10)
        self.ip = ip

    def connect(self) -> None:
        raw = socket.create_connection((self.ip, self.port), self.timeout)
        tls = ssl.create_default_context()
        self.sock = tls.wrap_socket(raw, server_hostname=self.host) if self.tls else raw


def _status_of(url: str, ip: str) -> tuple[int, str | None]:
    """One request for the first byte, never following a redirect itself."""
    parts = urlsplit(url)
    client = _Pinned(parts, ip)
    try:
        target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        client.request("GET", target, headers={"Range": "bytes=0-0"})
        response = client.getresponse()
        return response.status, response.getheader("location")
    finally:
        client.close()


def _hop(url: str) -> tuple[str | None, str]:
    """(verdict, url): a verdict ends the check; otherwise `url` is where the redirect points.
    A malformed address (bad port, IPv6 or IDNA), a non-ASCII redirect or a reply that is not
    HTTP is a broken link, never an error."""
    try:
        parts = urlsplit(url)
        ip = _checked(parts.hostname) if parts.scheme in WEB else None
        if ip is None:
            return "refused: not a public address", url
        status, location = _status_of(url, ip)
        if status in REDIRECTS and location:
            return None, urljoin(url, location)
    except (OSError, ValueError, BadResponseError) as error:  # UnicodeError is a ValueError
        log.info("link %s: %r", url, error)  # the raw error can name hosts; never stored or shown
        return "broken: could not connect", url
    return ("ok" if status < 400 else f"broken: HTTP {status}"), url  # noqa: PLR2004


def check(url: str) -> str:
    """'ok', or why not. Private addresses are refused before any connection, at every hop."""
    if urlsplit(url).scheme not in WEB:
        return "not checked: not a web address"
    for _ in range(HOPS):
        verdict, url = _hop(url)
        if verdict:
            return verdict
    return "broken: too many redirects"


def _out(link: DatasetLink) -> LinkOut:
    return LinkOut.model_validate(link, from_attributes=True)


@router.put("/{dataset_id}/draft/links/{name}")
def put_link(name: LinkName, body: LinkIn, draft: OwnDraft, db: DB) -> DatasetOut:
    """Add or replace a pointer; it is checked now and then daily."""
    dataset, version = draft
    url = str(body.url)
    db.commit()  # the check can take a minute; hold no connection meanwhile
    status = check(url)
    still_editable(db, version)
    link = DatasetLink(
        version_id=version.id,
        name=name,
        kind=body.kind,
        url=url,
        secret_env=body.secret_env,
        status=status,
        checked_at=datetime.now(UTC),
    )
    db.merge(link)
    file_changed(version)
    db.flush()
    audit.record(
        db,
        dataset.owner_id,
        audit.LinkAdded(dataset_id=dataset.id, name=name, url=url.split("?", maxsplit=1)[0]),
    )
    return dataset_out(db, dataset, version)


OwnedLink = tuple[Dataset, DatasetVersion, DatasetLink]


def _own_link(name: LinkName, draft: OwnDraft, db: DB) -> OwnedLink:
    return *draft, get_or_404(db, DatasetLink, (draft[1].id, name), "link_not_found")


@router.delete("/{dataset_id}/draft/links/{name}", status_code=204)
def remove_link(own: Annotated[OwnedLink, Depends(_own_link)], db: DB) -> None:
    """Remove an external pointer from the caller's draft."""
    dataset, version, link = own
    db.delete(link)
    file_changed(version)
    audit.record(db, dataset.owner_id, audit.LinkRemoved(dataset_id=dataset.id, name=link.name))


@router.get("/{dataset_id}/links")
def list_links(reader: Reader, db: DB) -> list[LinkOut]:
    """Addresses and credential names, for callers who may read the data."""
    return [_out(link) for link in links_of(db, reader[1])]


def check_all() -> int:
    """Check each distinct address once, a few at a time, holding no transaction meanwhile;
    returns how many pointers are broken or refused. A link readdressed meanwhile is left as its
    owner made it."""
    with Session(engine()) as db:
        urls = list(db.scalars(select(DatasetLink.url)))
    distinct = sorted(set(urls))
    with ThreadPoolExecutor(max_workers=8) as pool:
        found = dict(zip(distinct, pool.map(check, distinct), strict=True))
    with Session(engine()) as db, db.begin():
        for url, status in found.items():
            same = DatasetLink.url == url
            db.execute(update(DatasetLink).where(same).values(status=status, checked_at=func.now()))
    return sum(found[url].startswith(("broken", "refused")) for url in urls)


if __name__ == "__main__":
    print(f"{check_all()} broken links")  # noqa: T201
