"""Environment settings. Policy values (lifetimes, limits) are constants where they are used.
Nothing that ends up in harvested identifiers or on disk has a default: a wrong value would be
permanent, so the app refuses to start without it."""

from functools import cache
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

LOCAL = ("localhost", "127.0.0.1")


def _public(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in LOCAL):
        raise ValueError("must be https:// (http:// only for localhost)")
    return url.rstrip("/")


def _verified(url: str) -> str:
    """A database beyond this machine is reached over TLS with its certificate checked."""
    parts = make_url(url)
    if parts.host not in (None, "", *LOCAL, "::1") and parts.query.get("sslmode") != "verify-full":
        raise ValueError("a remote database needs ?sslmode=verify-full")
    return url


def _absolute(path: Path) -> Path:
    if not path.is_absolute():
        raise ValueError("must be an absolute path, on storage that outlives the app")
    return path


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: Annotated[str, AfterValidator(_verified)]
    hub_auth_secret: str = Field(min_length=32)
    public_url: Annotated[str, AfterValidator(_public)]  # in citations and OAI identifiers
    admin_email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")  # given to harvesters
    files_dir: Annotated[Path, AfterValidator(_absolute)]  # file bytes, named by SHA-256
    terminag_dir: Path | None = None  # Carob's terminag variables/ folder, for suggestions
    # clamd's "host:port"; "off" only where nothing real is uploaded (development, tests)
    clamd_address: str = Field(pattern=r"^([^:\s]+:\d+|off)$")


@cache
def settings() -> Settings:
    return Settings()  # pyright: ignore[reportCallIssue]  # values come from the environment
