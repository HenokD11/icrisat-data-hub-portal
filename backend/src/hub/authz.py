"""Who may do what to a dataset version (plan M2). Each rule is written once, as a SQL condition:
the same condition filters lists and answers for one dataset, so they cannot disagree, and a
permission change takes effect on the next query.

Data access by access level, for a released version:
  open: everyone signed in. cgiar: members of a CGIAR organisation.
  organisation: members of the owning organisation. restricted: nobody else.
Grants add people or email domains at any level; an embargo stops access by level until lifted.
The owner and the dataset's reviewers always have access. A record is visible to everyone signed
in, except a personal-data dataset's, which only people with data access see.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import ColumnElement, and_, exists, false, func, or_, select, true, tuple_
from sqlalchemy.orm import Session, aliased

from hub.access import Admin, Curator, access_of
from hub.models import Dataset, DatasetVersion, Grant, Membership, Organisation, User, VersionStatus

RELEASED: tuple[VersionStatus, ...] = ("published", "withdrawn")
LABEL = r"^\d{1,4}\.\d{1,4}$"  # a version number, e.g. 1.0


@dataclass(frozen=True)
class Who:
    """What the rules need to know about a caller, read once per request."""

    user_id: UUID
    admin: bool
    categories: tuple[UUID, ...]  # a curator's
    organisations: tuple[UUID, ...]  # active memberships
    cgiar: bool  # a member of a CGIAR organisation
    domain: str  # of the caller's email, for domain grants


ANONYMOUS = Who(
    user_id=UUID(int=0), admin=False, categories=(), organisations=(), cgiar=False, domain=""
)  # a caller with no account: released, open data only


def who(db: Session, user: User | None) -> Who:
    if user is None:
        return ANONYMOUS
    access = access_of(db, user)
    rows = db.execute(
        select(Organisation.id, Organisation.is_cgiar)
        .join(Membership)
        .where(Membership.user_id == user.id, Organisation.active)
    ).all()
    return Who(
        user_id=user.id,
        admin=isinstance(access, Admin),
        categories=tuple(access.category_ids) if isinstance(access, Curator) else (),
        organisations=tuple(r[0] for r in rows),
        cgiar=any(r[1] for r in rows),
        domain=user.email.rsplit("@", 1)[1],
    )


def _field(*path: str) -> ColumnElement[str]:
    """A metadata value as text; '' when absent, so comparisons never turn NULL."""
    return func.coalesce(DatasetVersion.document[path].astext, "")


def reviewer(w: Who) -> ColumnElement[bool]:
    """Admins review everything; a curator reviews the categories they hold."""
    if w.admin:
        return true()
    return _field("category_id").in_([str(c) for c in w.categories])


def granted(w: Who) -> ColumnElement[bool]:
    """An unexpired grant to the caller or their email domain."""
    return exists().where(
        Grant.dataset_id == Dataset.id,
        or_(Grant.user_id == w.user_id, Grant.domain == w.domain),
        Grant.expires_at > func.now(),
    )


def data(w: Who) -> ColumnElement[bool]:
    """Files, profiles, previews and samples. An embargo leaves only owner, reviewers, grantees."""
    level = _field("access_level")
    by_level = or_(
        level == "open",
        and_(level == "cgiar", true() if w.cgiar else false()),
        and_(level == "organisation", Dataset.organisation_id.in_(w.organisations)),
    )
    return or_(
        Dataset.owner_id == w.user_id,
        reviewer(w),
        and_(
            DatasetVersion.status == "published",  # a withdrawn version keeps only its record
            or_(granted(w), and_(Dataset.embargo_reason.is_(None), by_level)),
        ),
    )


def _personal() -> ColumnElement[bool]:
    return _field("personal_data", "answer") == "yes"


def profile(w: Who) -> ColumnElement[bool]:
    """Column names, profiles and sample values: data access, and for personal data only the
    owner and reviewers."""
    return or_(Dataset.owner_id == w.user_id, reviewer(w), and_(data(w), ~_personal()))


def record(w: Who) -> ColumnElement[bool]:
    """The metadata. Drafts are the owner's; reviewers see a version from submission."""
    if w == ANONYMOUS:  # no account: published open data, and the notice once it is withdrawn
        tombstone = and_(DatasetVersion.status == "withdrawn", _field("access_level") == "open")
        return or_(data(w), tombstone)  # open is never personal data (Metadata refuses it)
    return or_(
        Dataset.owner_id == w.user_id,
        and_(DatasetVersion.status != "draft", reviewer(w)),
        and_(DatasetVersion.status.in_(RELEASED), or_(~_personal(), data(w))),
    )


def current() -> ColumnElement[bool]:
    """Not older than the dataset's newest release: an earlier release never stands in for a
    later one that was withdrawn or made more restricted."""
    later = aliased(DatasetVersion)
    return ~exists().where(
        later.dataset_id == DatasetVersion.dataset_id,
        later.status.in_(RELEASED),
        tuple_(later.major, later.minor) > tuple_(DatasetVersion.major, DatasetVersion.minor),
    )


def newest(db: Session, w: Who, dataset_id: UUID) -> tuple[Dataset, DatasetVersion] | None:
    """The version the caller sees: the newest whose record they may see, among the newest
    release and anything after it."""
    query = (
        select(Dataset, DatasetVersion)
        .join(DatasetVersion)
        .where(Dataset.id == dataset_id, record(w), current())
        .order_by(DatasetVersion.major.desc(), DatasetVersion.minor.desc())
        .limit(1)
    )
    row = db.execute(query).first()
    return None if row is None else (row[0], row[1])


def numbered(
    db: Session, w: Who, dataset_id: UUID, number: str
) -> tuple[Dataset, DatasetVersion] | None:
    """Version `number` (e.g. 1.0) when the caller may see its record."""
    major, minor = (int(n) for n in number.split("."))
    query = (
        select(Dataset, DatasetVersion)
        .join(DatasetVersion)
        .where(Dataset.id == dataset_id, DatasetVersion.major == major)
        .where(DatasetVersion.minor == minor, record(w))
    )
    row = db.execute(query).first()
    return None if row is None else (row[0], row[1])


Rule = Callable[[Who], ColumnElement[bool]]


def allows(db: Session, w: Who, version: DatasetVersion, rule: Rule) -> bool:
    """The list filter, asked about one version."""
    query = select(DatasetVersion.id).join(Dataset).where(DatasetVersion.id == version.id, rule(w))
    return db.scalar(query) is not None


def reads(db: Session, w: Who, versions: Sequence[DatasetVersion], rule: Rule) -> set[UUID]:
    """The ids of `versions` for which `rule` holds on the version and on every later release:
    an earlier release never gives what a later one withdrew or restricted (as current() does
    for the newest version). One query, however many versions."""
    v = DatasetVersion
    query = select(v.id, v.dataset_id, v.major, v.minor, v.status, rule(w)).join(Dataset)
    query = query.where(v.dataset_id.in_({x.dataset_id for x in versions}))
    by_dataset: dict[UUID, list[tuple[UUID, int, int, VersionStatus, bool | None]]] = {}
    for id_, dataset_id, major, minor, status, ok in db.execute(query):
        by_dataset.setdefault(dataset_id, []).append((id_, major, minor, status, ok))

    def holds(x: DatasetVersion) -> bool:
        return all(
            ok
            for id_, major, minor, status, ok in by_dataset[x.dataset_id]
            if id_ == x.id or (status in RELEASED and (major, minor) > (x.major, x.minor))
        )

    return {x.id for x in versions if holds(x)}
