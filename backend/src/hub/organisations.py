"""Admin: organisations (affiliation only, never a permission) and their email domains.

Domains are a registry only: nothing derives membership from them until emails are verified.
"""

import re
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter
from pydantic import AfterValidator, BaseModel, StringConstraints
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from hub import audit
from hub.db import DB, get_or_404
from hub.models import Membership, Organisation, OrganisationDomain, User
from hub.security import AdminUser, Name

_CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz"
_ROR = re.compile(r"0[0-9a-hjkmnp-tv-z]{6}[0-9]{2}")


def _ror_id(value: str) -> str:
    """ROR ids: '0', six Crockford base32 characters, then a two-digit ISO 7064 checksum."""
    if not _ROR.fullmatch(value):
        raise ValueError("not a ROR id")
    number = 0
    for char in value[:7]:
        number = number * 32 + _CROCKFORD.index(char)
    if 98 - (number * 100 % 97) != int(value[7:]):
        raise ValueError("ROR id checksum does not match")
    return value


RorId = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True), AfterValidator(_ror_id)
]
Domain = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        to_lower=True,
        max_length=253,
        pattern=r"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$",
    ),
]

router = APIRouter(prefix="/admin/organisations", tags=["Administration"])


class OrganisationIn(BaseModel):
    name: Name
    ror_id: RorId | None = None
    is_cgiar: bool = False
    domains: list[Domain] = []


class OrganisationChange(BaseModel):
    """Only the fields sent change. Deactivating ends every membership; reactivating
    restores none."""

    name: Name | None = None
    ror_id: RorId | None = None
    is_cgiar: bool | None = None
    active: bool | None = None
    domains: list[Domain] | None = None


class OrganisationOut(OrganisationIn):
    id: UUID
    active: bool


def _out(db: Session, org: Organisation) -> OrganisationOut:
    domains = db.scalars(
        select(OrganisationDomain.domain).where(OrganisationDomain.organisation_id == org.id)
    )
    return OrganisationOut(
        id=org.id,
        name=org.name,
        ror_id=org.ror_id,
        is_cgiar=org.is_cgiar,
        active=org.active,
        domains=sorted(domains),
    )


def _set_domains(db: Session, org: Organisation, domains: list[str]) -> None:
    db.execute(delete(OrganisationDomain).where(OrganisationDomain.organisation_id == org.id))
    db.add_all(OrganisationDomain(domain=d, organisation_id=org.id) for d in set(domains))


@router.get("")
def list_organisations(_: AdminUser, db: DB) -> list[OrganisationOut]:
    """Every organisation with ROR id, CGIAR flag and domains; admins only. For names alone,
    use GET /organisations."""
    return [_out(db, o) for o in db.scalars(select(Organisation).order_by(Organisation.name))]


def _save(
    db: Session, admin: User, org: Organisation, domains: list[str] | None
) -> OrganisationOut:
    """Write domains, end memberships of an inactive organisation, and audit the change."""
    db.flush()
    if domains is not None:
        _set_domains(db, org, domains)
    removed: list[UUID] = []
    if not org.active:
        members = delete(Membership).where(Membership.organisation_id == org.id)
        removed = sorted(db.scalars(members.returning(Membership.user_id)))
    event = audit.OrganisationChanged(
        organisation_id=org.id, active=org.active, removed_members=removed
    )
    audit.record(db, admin.id, event)
    return _out(db, org)


@router.post("", status_code=201)
def create_organisation(body: OrganisationIn, admin: AdminUser, db: DB) -> OrganisationOut:
    """Register an organisation; admins only."""
    org = Organisation(name=body.name, ror_id=body.ror_id, is_cgiar=body.is_cgiar, active=True)
    db.add(org)
    return _save(db, admin, org, body.domains)


@router.patch("/{organisation_id}")
def change_organisation(
    organisation_id: UUID, body: OrganisationChange, admin: AdminUser, db: DB
) -> OrganisationOut:
    """Rename, deactivate or change an organisation's ROR id, CGIAR flag or domains; admins only."""
    org = get_or_404(db, Organisation, organisation_id, "organisation_not_found")
    for field, value in body.model_dump(exclude_unset=True, exclude={"domains"}).items():
        if value is not None or field == "ror_id":  # an explicit null clears only the ROR id
            setattr(org, field, value)
    return _save(db, admin, org, body.domains)
