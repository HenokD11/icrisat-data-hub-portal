"""Journey (plan M4, safety before parsing): with CLAMD_ADDRESS set, every upload is scanned by
clamd before anything reads it. Infected files are refused and nothing is kept; when the scanner
does not answer, uploads are refused (fail closed) and the hub reports itself not ready.

A small fake clamd speaks the real INSTREAM and PING protocol on 127.0.0.1. It flags a marker
of its own rather than the EICAR test file, which a desktop antivirus quarantines as soon as the
hub writes it to disk."""

import hashlib
import socketserver
import threading
from collections.abc import Iterator
from uuid import uuid4

import pytest
from conftest import API, contributor, new_client, new_dataset
from fastapi.testclient import TestClient

from hub.parquet import stored
from hub.settings import settings

INFECTED = b"HUB-FAKE-CLAMD-TEST-SIGNATURE"


class FakeClamd(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        command = b""
        while not command.endswith(b"\0"):
            command += self.rfile.read(1)
        if command == b"zPING\0":
            self.wfile.write(b"PONG\0")
            return
        data = b""
        while size := int.from_bytes(self.rfile.read(4), "big"):
            data += self.rfile.read(size)
        verdict = b"Hub-Test-Signature FOUND" if INFECTED in data else b"OK"
        self.wfile.write(b"stream: " + verdict + b"\0")


@pytest.fixture
def clamd(monkeypatch: pytest.MonkeyPatch) -> Iterator[socketserver.TCPServer]:
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), FakeClamd)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("CLAMD_ADDRESS", f"127.0.0.1:{server.server_address[1]}")
    settings.cache_clear()
    yield server
    server.shutdown()
    server.server_close()
    monkeypatch.undo()
    settings.cache_clear()


def _stored(content: bytes) -> bool:
    return stored(hashlib.sha256(content).hexdigest()).exists()


def test_uploads_are_scanned_and_refused_when_infected_or_unscanned(
    admin: TestClient, clamd: socketserver.TCPServer
) -> None:
    ana, org, _ = contributor(admin)
    at = new_dataset(ana, org)
    anyone = new_client()
    assert anyone.get(f"{API}/ready").json() == {"status": "ready"}

    clean = b"plot,yield\n1,2.5\n"
    assert ana.put(f"{at}/draft/files/plots.csv", content=clean).status_code == 200

    infected = ana.put(f"{at}/draft/files/infected.csv", content=INFECTED)
    assert infected.status_code == 422
    assert infected.json()["error"] == {
        "code": "malware_found",
        "details": None,  # the signature goes to the server log, never to the uploader
    }
    assert not _stored(INFECTED)
    assert [f["name"] for f in ana.get(at).json()["files"]] == ["plots.csv"]

    clamd.shutdown()
    clamd.server_close()
    other = f"plot,note\n1,{uuid4().hex}\n".encode()  # bytes the hub has never held
    unscanned = ana.put(f"{at}/draft/files/more.csv", content=other)
    assert (unscanned.status_code, unscanned.json()["error"]["code"]) == (
        503,
        "scanner_unavailable",
    )
    assert not _stored(other)
    ready = anyone.get(f"{API}/ready")
    assert (ready.status_code, ready.json()["error"]["code"]) == (503, "scanner_unavailable")
