"""Pembantu bersama untuk tes kerangka kolektor (tanpa tes di berkas ini).

Berisi jam palsu, situs palsu berbasis ``httpx.MockTransport``, penjaga yang menggagalkan
socket sungguhan, dan fungsi pekerja untuk tes lintas proses (harus berada di tingkat modul
agar dapat di-pickle oleh ``multiprocessing`` mode spawn pada Windows).
"""

from datetime import datetime, timezone
import json
import os
import socket
import time

import httpx
import pytest

START = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc).timestamp()


class FakeClock:
    """Jam dan tidur terkendali: ``sleep`` memajukan jam dan dicatat."""

    def __init__(self, start=START):
        self.t = float(start)
        self.sleeps = []

    def now(self):
        return self.t

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.t += seconds

    def advance(self, seconds):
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

    def route(self, path, fn):
        self.routes[path] = fn if callable(fn) else (lambda request, _r=fn: _r)
        return self

    def body(self, path, content, status=200, **headers):
        return self.route(path, lambda request: httpx.Response(status, content=content, headers=headers))

    def robots(self, text, status=200):
        return self.route("/robots.txt", lambda request: httpx.Response(status, text=text))

    def __call__(self, request):
        stamp = self.clock.now() if self.clock else time.time()
        self.requests.append((request.url.host, request.url.path, dict(request.headers), stamp))
        handler = self.routes.get(request.url.path)
        if handler is None:
            return httpx.Response(404, text="tidak ada")
        return handler(request)

    @property
    def transport(self):
        return httpx.MockTransport(self)

    def data_requests(self):
        return [r for r in self.requests if r[1] != "/robots.txt"]

    def paths(self):
        return [r[1] for r in self.requests]


class FailingStream(httpx.SyncByteStream):
    """Aliran yang memberi sebagian isi lalu putus (respons terpotong)."""

    def __init__(self, head=b"a,b\n1,2\n"):
        self.head = head

    def __iter__(self):
        yield self.head
        raise httpx.ReadError("koneksi diputus")


class EndlessStream(httpx.SyncByteStream):
    """Aliran tanpa Content-Length yang melampaui batas ukuran."""

    def __init__(self, chunk=b"x" * 1024, count=64):
        self.chunk, self.count = chunk, count

    def __iter__(self):
        for _ in range(self.count):
            yield self.chunk


TEST_CONTACT = "uji@example.invalid"


def write_allowlist(path, hosts=("data.example.go.id",), *, approved_by=None, contact=TEST_CONTACT,
                    mode="boleh_ambil_setelah_persetujuan", include_subdomains=False, extra=(),
                    project="SandboxKendalCollector/1.0"):
    """Tulis allowlist sintetis ke ``path`` (kontak sintetis; tidak ada identitas nyata)."""
    domains = [{"host": h, "include_subdomains": include_subdomains, "proposed_mode": mode}
               for h in hosts] + list(extra)
    document = {"version": "uji", "approved_by": approved_by, "approved_at": None,
                "user_agent": {"project": project, "contact": contact}, "domains": domains}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def read_log(data_dir):
    lines = []
    for path in sorted((data_dir / "log").glob("permintaan-*.jsonl")):
        lines += [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    return lines


def files_under(directory):
    return sorted(str(p.relative_to(directory)) for p in directory.rglob("*") if p.is_file())


# -- pekerja lintas proses ----------------------------------------------------------------


def hold_worker(data_dir, domain, trace_path, hold_seconds, rounds, start_event):
    """Ambil kunci domain berulang kali dan catat masuk/keluar ke berkas jejak bersama."""
    from kendal.data.collectors.ratelimit import DomainLimiter

    limiter = DomainLimiter(data_dir)
    start_event.wait(30)
    for _ in range(rounds):
        with limiter.lock(domain, min_interval=0.0, timeout=60):
            with open(trace_path, "a", encoding="utf-8") as trace:
                trace.write(f"masuk {os.getpid()}\n")
                trace.flush()
            time.sleep(hold_seconds)
            with open(trace_path, "a", encoding="utf-8") as trace:
                trace.write(f"keluar {os.getpid()}\n")
                trace.flush()


def delay_worker(data_dir, domain, now, min_interval, result_path):
    """Ambil kunci dengan jam palsu bernilai tetap dan laporkan tidur yang diminta."""
    from kendal.data.collectors.ratelimit import DomainLimiter

    sleeps = []
    limiter = DomainLimiter(data_dir, clock=lambda: now, sleep=sleeps.append)
    with limiter.lock(domain, min_interval=min_interval):
        pass
    with open(result_path, "w", encoding="utf-8") as handle:
        json.dump(sleeps, handle)


def crash_worker(data_dir, domain, held_event, release_event):
    """Pegang kunci lalu menunggu sampai dimatikan paksa oleh proses induk."""
    from kendal.data.collectors.ratelimit import DomainLimiter

    with DomainLimiter(data_dir).lock(domain, min_interval=0.0):
        held_event.set()
        release_event.wait(60)
