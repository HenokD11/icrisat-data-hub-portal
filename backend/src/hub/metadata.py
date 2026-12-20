"""The dataset metadata profile: CGSpace's required fields plus the hub's own (plan M5).

A draft may leave any field empty; `missing()` lists what submission still needs. Controlled
lists are types, so a free-text country, language, licence or subject never validates.
"""

from datetime import date
from typing import Annotated, Literal, Self
from uuid import UUID

import pycountry
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from hub.security import PRINTABLE, Email, Name

ORCID_CHECK_BASE = 11
ORCID_X = 10
DESCRIPTION_MIN = 50  # enough to reuse the data; a draft may save less


def _country(code: str) -> str:
    if pycountry.countries.get(alpha_2=code) is None:
        raise ValueError("not an ISO 3166-1 alpha-2 country code")
    return code


def _language(code: str) -> str:
    """pycountry's language database is untyped, hence the one ignore."""
    if pycountry.languages.get(alpha_3=code) is None:  # pyright: ignore[reportUnknownMemberType]
        raise ValueError("not an ISO 639-3 language code")
    return code


def _orcid(value: str) -> str:
    """ISO 7064 MOD 11-2 check character, as ORCID specifies."""
    total = 0
    for digit in value.replace("-", "")[:-1]:
        total = (total + int(digit)) * 2
    check = (12 - total % ORCID_CHECK_BASE) % ORCID_CHECK_BASE
    if value[-1] != ("X" if check == ORCID_X else str(check)):
        raise ValueError("ORCID check digit does not match")
    return value


Country = Annotated[
    str, StringConstraints(to_upper=True, pattern=r"^[A-Za-z]{2}$"), AfterValidator(_country)
]
Language = Annotated[
    str, StringConstraints(to_lower=True, pattern=r"^[A-Za-z]{3}$"), AfterValidator(_language)
]
Orcid = Annotated[
    str, StringConstraints(pattern=r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$"), AfterValidator(_orcid)
]
AGROVOC = r"^http://aims\.fao\.org/aos/agrovoc/c_\w+$"  # a concept URI
Licence = Literal[
    "CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "CC-BY-NC-SA-4.0", "CC0-1.0", "ODbL-1.0"
]
DatasetType = Literal["Dataset", "Database", "Map", "Image", "Software"]
AccessLevel = Literal["open", "cgiar", "organisation", "restricted"]  # rules come with M2
Text = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=10_000, pattern=PRINTABLE),
]
Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300, pattern=PRINTABLE)
]


class Person(BaseModel):
    name: Name
    orcid: Orcid | None = None


class Contact(BaseModel):
    name: Name
    email: Email


class BoundingBox(BaseModel):
    kind: Literal["bbox"] = "bbox"
    west: float = Field(ge=-180, le=180)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-180, le=180)
    north: float = Field(ge=-90, le=90)

    @model_validator(mode="after")
    def _south_of_north(self) -> Self:
        if self.south > self.north:
            raise ValueError("south must not be north of north")
        return self


class Subject(BaseModel):
    """An AGROVOC concept and the English name it was picked by (GET /vocab/agrovoc)."""

    uri: Annotated[str, StringConstraints(pattern=AGROVOC)]
    label: Name


class NamedArea(BaseModel):
    kind: Literal["area"] = "area"
    name: Name


class NoPersonalData(BaseModel):
    answer: Literal["no"] = "no"


class PersonalData(BaseModel):
    answer: Literal["yes"] = "yes"
    consent_scope: Text


Place = Annotated[BoundingBox | NamedArea, Field(discriminator="kind")]
PersonalDataAnswer = Annotated[NoPersonalData | PersonalData, Field(discriminator="answer")]


class Metadata(BaseModel):
    """CG Core names where they exist. Citation and identifiers are generated, never typed."""

    model_config = ConfigDict(extra="forbid")

    title: Title | None = None
    description: Text | None = None
    authors: list[Person] = []
    issue_date: date | None = None
    type: DatasetType | None = None
    licence: Licence | None = None
    access_level: AccessLevel | None = None  # CGSpace access rights derive from it
    access_conditions: Text | None = None  # what the owner asks of anyone requesting access
    # Croissant's responsible-AI fields: how the data was collected, its known limits and
    # biases, and what it is meant for.
    collection: Text | None = None
    limitations: Text | None = None
    biases: Text | None = None
    intended_uses: Text | None = None
    category_id: UUID | None = None
    contact: Contact | None = None
    personal_data: PersonalDataAnswer | None = None
    countries: list[Country] = []
    languages: list[Language] = []
    subjects: list[Subject] = []
    place: Place | None = None
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="after")
    def _personal_data_never_open(self) -> Self:
        if isinstance(self.personal_data, PersonalData) and self.access_level == "open":
            raise ValueError("a dataset with personal data cannot be open")
        return self

    @model_validator(mode="after")
    def _dates_in_order(self) -> Self:
        if self.start_date and self.end_date and self.start_date > self.end_date:
            raise ValueError("start_date must not be after end_date")
        return self


REQUIRED = (
    "title",
    "authors",
    "issue_date",
    "type",
    "licence",
    "access_level",
    "category_id",
    "description",
    "contact",
    "personal_data",
)


def missing(metadata: Metadata) -> list[str]:
    """Required fields still empty, or a description too short to reuse the data: submission is
    refused until this is []."""
    short = len(metadata.description or "") < DESCRIPTION_MIN
    return [
        f for f in REQUIRED if getattr(metadata, f) in (None, []) or (f == "description" and short)
    ]
