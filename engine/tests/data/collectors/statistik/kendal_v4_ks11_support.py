"""Pembantu tes kolektor statistik KS-11 (bukan tes). Berisi jam palsu, situs palsu MockTransport,
penjaga jaringan, allowlist uji sintetis (kontak ``uji@example.invalid``) dan pembaca rekaman.

Rekaman di ``rekaman/``: ``kda-*.kata.json`` adalah KUTIPAN KECIL berkas lokal KDA 2026 (koordinat
kata hasil ``pdftotext -bbox``); ``halaman-publikasi-uji.html``, ``tabel-bps-uji.json`` dan
``podes-desa-uji.csv`` adalah FIXTURE SINTETIS berlabel (angka uji, bukan data BPS).
"""

from datetime import datetime, timezone
import json
from pathlib import Path
import socket
import time

import httpx
import pytest

from kendal.data.collectors.statistik import pdf_kda

REKAMAN = Path(__file__).parent / "rekaman"
START = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc).timestamp()
TEST_CONTACT = "uji@example.invalid"


class FakeClock:
    def __init__(self, start=START):
        self.t = float(start)
        self.sleeps = []

    def now(self):
        return self.t

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.t += seconds


@pytest.fixture
def no_network(monkeypatch):
    """Gagalkan setiap upaya membuka socket sungguhan selama tes."""

    def refuse(*args, **kwargs):
        raise AssertionError("tes tidak boleh menyentuh jaringan")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket.socket, "connect_ex", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


class Site:
    """Situs palsu: ``route(path, fn)`` dengan ``fn(request) -> httpx.Response``."""

    def __init__(self, clock=None):
        self.clock = clock
        self.routes = {}
        self.requests = []
        self.agents = []

    def body(self, path, content, status=200, **headers):
        self.routes[path] = lambda request: httpx.Response(status, content=content, headers=headers)
        return self

    def robots(self, text, status=200):
        self.routes["/robots.txt"] = lambda request: httpx.Response(status, text=text)
        return self

    def __call__(self, request):
        stamp = self.clock.now() if self.clock else time.time()
        self.requests.append((request.url.host, request.url.path, stamp))
        self.agents.append(request.headers.get("user-agent"))
        handler = self.routes.get(request.url.path)
        return httpx.Response(404, text="tidak ada") if handler is None else handler(request)

    @property
    def transport(self):
        return httpx.MockTransport(self)

    def data_requests(self):
        return [r for r in self.requests if r[1] != "/robots.txt"]

    def hosts(self):
        return {r[0] for r in self.requests}


def write_allowlist(path, modes, *, approved_by=None, contact=TEST_CONTACT):
    """Allowlist sintetis; ``modes`` memetakan host ke ``proposed_mode``."""
    document = {
        "version": "uji", "approved_by": approved_by, "approved_at": None,
        "user_agent": {"project": "SandboxKendalCollector/1.0", "contact": contact},
        "domains": [{"host": host, "include_subdomains": False, "proposed_mode": mode}
                    for host, mode in modes.items()],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def baca_rekaman(nama):
    return (REKAMAN / nama).read_bytes()


def kata_dari_rekaman(nama):
    data = json.loads((REKAMAN / nama).read_text(encoding="utf-8"))
    return [pdf_kda.Kata(*row) for row in data["kata"]]


def files_under(directory):
    return sorted(str(p.relative_to(directory)) for p in Path(directory).rglob("*") if p.is_file())


def baca_log(data_dir):
    lines = []
    for path in sorted((Path(data_dir) / "log").glob("permintaan-*.jsonl")):
        lines += [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    return lines
