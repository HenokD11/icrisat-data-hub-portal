"""Malware scan of every upload by clamd (ClamAV's daemon) over its INSTREAM protocol, before
anything parses the file. Fail closed: the app does not start without CLAMD_ADDRESS (`off` is
for development and tests), and while clamd does not answer every upload is refused. Nothing
infected is stored: the caller deletes the temporary file.
"""

import socket
from collections.abc import Iterable
from functools import partial
from itertools import chain
from pathlib import Path

from hub.settings import settings

CHUNK = 64 * 1024
TIMEOUT = 60  # seconds per socket operation; clamd answers once the whole stream is scanned


class MalwareFoundError(ValueError):
    """The message is the signature clamd found."""


class ScannerUnavailableError(OSError):
    """clamd did not answer, or answered with an error."""


def _ask(address: str, command: bytes, chunks: Iterable[bytes]) -> str:
    """One z-command (NUL-terminated); chunks go length-prefixed, as INSTREAM wants them."""
    host, _, port = address.rpartition(":")
    with socket.create_connection((host, int(port)), timeout=TIMEOUT) as conn:
        conn.sendall(b"z" + command + b"\0")
        for chunk in chunks:
            conn.sendall(len(chunk).to_bytes(4, "big") + chunk)
        reply = b""
        while not reply.endswith(b"\0") and (part := conn.recv(4096)):
            reply += part
    return reply.rstrip(b"\0").decode(errors="replace")


def scan(path: Path) -> None:
    """Raises MalwareFoundError or ScannerUnavailableError; no scan when CLAMD_ADDRESS is off."""
    address = settings().clamd_address
    if address == "off":
        return
    try:
        with path.open("rb") as handle:
            body = chain(iter(partial(handle.read, CHUNK), b""), [b""])  # b"": the end
            reply = _ask(address, b"INSTREAM", body)
    except OSError as error:
        raise ScannerUnavailableError(str(error)) from error
    if reply.endswith(" FOUND"):
        raise MalwareFoundError(reply.removeprefix("stream: ").removesuffix(" FOUND"))
    if reply != "stream: OK":  # "... ERROR", such as a stream over clamd's StreamMaxLength
        raise ScannerUnavailableError(reply)


def answers() -> bool:
    """clamd answers PING with PONG, or scanning is off."""
    address = settings().clamd_address
    try:
        return address == "off" or _ask(address, b"PING", []) == "PONG"
    except OSError:
        return False
