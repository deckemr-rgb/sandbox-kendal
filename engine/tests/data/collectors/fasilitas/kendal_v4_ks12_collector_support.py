"""Pembantu tes kolektor fasilitas KS-12 (tanpa tes). Semua data buatan agen, berlabel sintetis."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import socket
import time

import httpx
import pytest
from shapely.geometry import box

from kendal.facility import Boundary

REKAMAN = Path(__file__).parent / "rekaman"
START = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc).timestamp()
TEST_CONTACT = "uji@example.invalid"
A, B = "33.24.01.2001", "33.24.01.2002"

HOSTS = {
    "kemdikbud": "referensi.data.kemdikbud.go.id", "kemenag": "emis.kemenag.go.id",
    "kemenkes": "fasyankes.kemkes.go.id", "bpjs": "www.bpjs-kesehatan.go.id", "pasar": "www.kemendag.go.id",
    "osm-overpass": "overpass-api.de",
}
REKAMAN_FILES = {
    "kemdikbud": "kemdikbud-sintetis.csv", "kemenag": "kemenag-sintetis.csv", "kemenkes": "kemenkes-sintetis.json",
    "bpjs": "bpjs-sintetis.csv", "pasar": "pasar-sintetis.csv", "osm-overpass": "overpass-sintetis.json",
}
URLS = {key: f"https://{host}/uji/{REKAMAN_FILES[key]}" for key, host in HOSTS.items()}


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
    def refuse(*args, **kwargs):
        raise AssertionError("tes tidak boleh menyentuh jaringan")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket.socket, "connect_ex", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


class Site:
    """Situs palsu: ``route(host, path, fn)`` dengan ``fn(request) -> httpx.Response``."""

    def __init__(self, clock=None):
        self.clock = clock
        self.routes = {}
        self.requests = []

    def body(self, host, path, content, status=200, **headers):
        self.routes[(host, path)] = lambda request: httpx.Response(status, content=content, headers=headers)
        return self

    def robots(self, host, text, status=200):
        self.routes[(host, "/robots.txt")] = lambda request: httpx.Response(status, text=text)
        return self

    def __call__(self, request):
        stamp = self.clock.now() if self.clock else time.time()
        self.requests.append((request.url.host, request.url.path, stamp))
        handler = self.routes.get((request.url.host, request.url.path))
        return handler(request) if handler else httpx.Response(404, text="tidak ada")

    @property
    def transport(self):
        return httpx.MockTransport(self)

    def data_requests(self):
        return [r for r in self.requests if r[1] != "/robots.txt"]


def rekaman(key):
    return (REKAMAN / REKAMAN_FILES[key]).read_bytes()


def serve_all(site, keys=None, overrides=None):
    """Pasang semua rekaman pada URL ``URLS``. ``overrides`` memetakan key ke byte pengganti."""
    for key in keys or HOSTS:
        content = (overrides or {}).get(key, rekaman(key))
        site.body(HOSTS[key], f"/uji/{REKAMAN_FILES[key]}", content)
    return site


def write_allowlist(path, hosts=tuple(HOSTS.values()), *, approved_by="pemilik (uji)", contact=TEST_CONTACT,
                    mode="boleh_ambil_setelah_persetujuan", modes=None):
    domains = [{"host": h, "include_subdomains": False, "proposed_mode": (modes or {}).get(h, mode)} for h in hosts]
    document = {"version": "uji", "approved_by": approved_by, "approved_at": None,
                "user_agent": {"project": "SandboxKendalCollector/1.0", "contact": contact}, "domains": domains}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def boundary():
    villages = [(A, box(110.00, -7.10, 110.10, -7.00)), (B, box(110.10, -7.10, 110.20, -7.00))]
    return Boundary.from_villages(villages, county=box(110.00, -7.10, 110.20, -7.00), source="sintetis: dua kotak")


# -- REV-C sintetis ---------------------------------------------------------------------------

def _feature(ident, layer, category, name, lon, lat, admin, sources, rights):
    return {"type": "Feature", "id": ident,
            "properties": {"layer": layer, "category": category, "name": name, "adminIds": admin,
                           "districtIds": [a[:8] for a in admin], "sourceIds": sources, "sourceObjectRefs": [ident],
                           "containment": "intersects-no-allocation", "validPeriod": None, "rights": rights,
                           "heightM": None, "heightProvenance": None},
            "geometry": {"type": "Point", "coordinates": [lon, lat]}}


OSM = ["osm-java-20261129", "big-kendal-archive"]
OVT = ["overture-places-20261118", "big-kendal-archive"]
REVC_FEATURES = [
    _feature("osm:node/101", "school", "school", "SD Negeri 1 Ngabean", 110.0501, -7.0501, [A], OSM, "ODbL 1.0"),
    _feature("overture:place/aaa", "school", "elementary_school", "SDN 1 Ngabean", 110.0503, -7.0503, [A], OVT,
             "CDLA-Permissive-2.0"),
    _feature("overture:place/bbb", "school", "place_of_learning", "TK Melati Indah", 110.0900, -7.0900, [A], OVT,
             "CDLA-Permissive-2.0"),
    _feature("overture:place/ccc", "health", "hospital", "Puskesmas Uji Utara", 110.0551, -7.0551, [A], OVT,
             "CDLA-Permissive-2.0"),
    _feature("overture:place/ddd", "health", "outpatient_care_facility", "dr. Contoh Perorangan", 110.0351, -7.0351,
             [A], OVT, "CDLA-Permissive-2.0"),
    _feature("osm:node/102", "market", "marketplace", "Pasar Uji Baru", 110.1101, -7.0501, [B], OSM, "ODbL 1.0"),
    _feature("osm:node/103", "poi", "muslim_place_of_worship", "Masjid Uji", 110.0520, -7.0520, [A], OSM, "ODbL 1.0"),
    _feature("overture:place/eee", "poi", "restaurant", "Warung Uji", 110.0570, -7.0570, [A], OVT,
             "CDLA-Permissive-2.0"),
    _feature("overture:place/fff", "poi", "park", None, 110.0580, -7.0580, [A], OVT, "CDLA-Permissive-2.0"),
    _feature("overture:place/ggg", "poi", "fire_station", "Pos Damkar Luar", 110.5000, -7.0500, [], OVT,
             "CDLA-Permissive-2.0"),
    _feature("overture:place/hhh", "shop", "convenience_store", "Toko Uji", 110.0600, -7.0600, [A], OVT,
             "CDLA-Permissive-2.0"),
    {"type": "Feature", "id": "building/1", "properties": {"layer": "building", "category": "building",
     "name": None, "adminIds": [A], "districtIds": ["33.24.01"], "sourceIds": OSM, "sourceObjectRefs": [],
     "containment": "x", "validPeriod": None, "rights": "ODbL 1.0", "heightM": None, "heightProvenance": None},
     "geometry": {"type": "Polygon", "coordinates": [[[110.0, -7.0], [110.001, -7.0], [110.001, -7.001], [110.0, -7.0]]]}},
]


def make_revc(directory, features=None, *, tamper=False):
    """Tulis ``manifest.json`` dan muatan JSON REV-C sintetis di ``directory`` (yang dibuat bila perlu)."""
    directory.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"features": REVC_FEATURES if features is None else features}, ensure_ascii=False).encode()
    digest = hashlib.sha256(payload).hexdigest()
    (directory / f"{digest}.json").write_bytes(payload + (b" " if tamper else b""))
    manifest = {
        "schema": 1, "geographyVersion": "kendal-big-atlas-uji", "cutoffAt": "2026-11-30T23:59:59+07:00",
        "payloadSha256": digest,
        "sources": [
            {"id": "big-kendal-archive", "title": "Batas administrasi sintetis", "publisher": "BIG / Atlas (uji)",
             "url": None, "version": "uji", "observedPeriod": None, "releasedAt": None, "accessedAt": "2026-11-30T17:25:35Z",
             "sha256": "a" * 64, "rights": "Izin publikasi §0.3", "attribution": "BIG"},
            {"id": "osm-java-20261129", "title": "Ekstrak OSM Jawa (uji)", "publisher": "OpenStreetMap / Geofabrik",
             "url": "https://download.geofabrik.de/asia/indonesia/java/java-261129.osm.pbf", "version": "2026-11-29",
             "observedPeriod": "Pemetaan hingga ekstrak 29 November 2026", "releasedAt": None,
             "accessedAt": "2026-11-30T17:27:37Z", "sha256": "b" * 64, "rights": "ODbL 1.0"},
            {"id": "overture-places-20261118", "title": "Overture Places November 2026 (uji)",
             "publisher": "Overture Maps Foundation", "url": None, "version": "2026-11-18.0", "observedPeriod": None,
             "releasedAt": None, "accessedAt": "2026-12-01T13:29:26Z", "sha256": "c" * 64,
             "rights": "CDLA-Permissive-2.0; Apache-2.0 (Foursquare); CC0-1.0 (AllThePlaces)"},
        ],
    }
    (directory / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return directory
