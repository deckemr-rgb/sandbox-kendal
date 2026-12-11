"""Pembantu bersama tes KS-13 (tanpa tes di berkas ini).

REV-C dan batas desa SINTETIS berlabel (dibuat agen; bukan data Kendal). Rekaman Overpass dan portal
juga sintetis; tidak ada yang berasal dari internet. Tes tidak menyentuh jaringan.
"""

import hashlib
import json
from pathlib import Path
import socket
import time

import httpx
import pytest

START = 1_794_391_200.0  # 2026-12-11T10:00:00Z
TEST_CONTACT = "uji@example.invalid"
REPO = Path(__file__).resolve().parents[5]

LABEL = "sintetis: dibuat agen untuk tes KS-13, bukan data Kendal"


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
    """Situs palsu per host: ``route(host, path, fn_or_response)``."""

    def __init__(self, clock=None):
        self.clock = clock
        self.routes = {}
        self.requests = []

    def route(self, host, path, response):
        self.routes[(host, path)] = response if callable(response) else (lambda request, _r=response: _r)
        return self

    def robots(self, host, text, status=200):
        return self.route(host, "/robots.txt", httpx.Response(status, text=text))

    def __call__(self, request):
        self.requests.append((request.url.host, request.url.path, str(request.url)))
        handler = self.routes.get((request.url.host, request.url.path))
        return httpx.Response(404, text="tidak ada") if handler is None else handler(request)

    @property
    def transport(self):
        return httpx.MockTransport(self)

    def data_requests(self):
        return [r for r in self.requests if r[1] != "/robots.txt"]


def write_allowlist(path, entries, *, approved_by=None, contact=TEST_CONTACT):
    """``entries`` = [(host, proposed_mode)]. Kontak sintetis (example.invalid)."""
    document = {"version": "uji", "approved_by": approved_by, "approved_at": None,
                "user_agent": {"project": "SandboxKendalCollector/1.0", "contact": contact},
                "domains": [{"host": h, "include_subdomains": False, "proposed_mode": m} for h, m in entries]}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


# -- batas desa sintetis ---------------------------------------------------------------------

DESA = ["33.24.01.2001", "33.24.01.2002", "33.24.02.2001", "33.24.03.2001"]


def _square(x, y, size=0.05):
    return [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]


def write_admin(directory):
    directory.mkdir(parents=True, exist_ok=True)
    desa = [[code, [_square(110.0 + 0.05 * i, -7.0)]] for i, code in enumerate(DESA)]
    (directory / "batas-desa.json").write_text(json.dumps(desa), encoding="utf-8")
    kecamatan = [["33.24.01", [_square(110.0, -7.0, 0.2)]]]
    (directory / "batas-kecamatan.json").write_text(json.dumps(kecamatan), encoding="utf-8")
    return directory


# -- REV-C sintetis -------------------------------------------------------------------------

# koordinat simpul (ref -> lon, lat)
NODES = {1: (110.000, -7.000), 2: (110.010, -7.000), 3: (110.020, -7.000), 4: (110.030, -7.000),
         5: (110.040, -7.000), 6: (110.010, -7.010), 10: (110.100, -7.100), 11: (110.110, -7.100)}


def _way(kelas, arah, maxspeed, refs):
    return [kelas, arah, maxspeed, [[[r, *NODES[r]] for r in refs]]]


ROAD_GRAPH = {
    "osm:way/101": _way("primary", "both", None, [1, 2, 3]),
    "osm:way/102": _way("residential", "both", None, [3, 4]),
    "osm:way/103": _way("residential", "forward", None, [4, 5]),
    "osm:way/104": _way("tertiary", "both", 50, [2, 6]),
    "osm:way/105": _way("track", "both", None, [10, 11]),
}
ROAD_ADMIN = {"osm:way/101": [DESA[0]], "osm:way/102": [DESA[1]], "osm:way/103": [DESA[1]],
              "osm:way/104": [DESA[0]], "osm:way/105": [DESA[2]]}


def _feature(fid, layer, category, admin, geometry, name=None, height=None, rights="ODbL 1.0"):
    return {"type": "Feature", "id": fid, "properties": {
        "layer": layer, "category": category, "name": name, "adminIds": admin, "rights": rights, "heightM": height},
        "geometry": geometry}


def write_revc(directory, *, tamper=False):
    """Tulis ``manifest.json`` dan ``<sha256>.json`` REV-C sintetis ke ``directory``/geography."""
    geography = directory / "geography"
    geography.mkdir(parents=True, exist_ok=True)
    features = [_feature(fid, "road", ROAD_GRAPH[fid][0], ROAD_ADMIN[fid],
                         {"type": "LineString", "coordinates": [[0, 0], [1, 1]]}) for fid in ROAD_GRAPH]
    square = {"type": "Polygon", "coordinates": _square(110.0, -7.0, 0.001)}
    features += [
        _feature("esa:1", "land-cover", "10", [DESA[0]], square, name="Pepohonan", rights="CC BY 4.0"),
        _feature("esa:2", "land-cover", "10", [DESA[0], DESA[1]], square, name="Pepohonan", rights="CC BY 4.0"),
        _feature("esa:3", "land-cover", "50", [DESA[1]], square, name="Lahan terbangun", rights="CC BY 4.0"),
        _feature("osm:way/b1", "building", "yes", [DESA[0]], square, height=7.5),
        _feature("osm:way/b2", "building", "yes", [DESA[0]], square),
        _feature("osm:way/b3", "building", "yes", [], square),
    ]
    payload = json.dumps({"features": features, "roadGraph": ROAD_GRAPH, "poiCrosswalk": {}}).encode("utf-8")
    sha = hashlib.sha256(payload).hexdigest()
    manifest = {
        "schema": 1, "geographyVersion": "sintetis-uji", "payloadSha256": sha,
        "sources": [
            {"id": "osm-java-20261129", "version": "2026-11-29", "releasedAt": None, "availableBy": "2026-11-29T21:21:19Z",
             "accessedAt": "2026-11-30T17:27:37Z", "rights": "ODbL 1.0", "observedPeriod": "sintetis",
             "url": "https://download.geofabrik.de/asia/indonesia/java/java-261129.osm.pbf",
             "derivativeMethod": LABEL},
            {"id": "esa-worldcover-2021-v200", "version": "2021 v200", "releasedAt": "2022-11-03T00:00:00Z",
             "availableBy": None, "accessedAt": "2026-11-30T17:21:43Z", "rights": "CC BY 4.0"}],
        "layers": [{"id": "hazard", "status": "missing", "reason": "sintetis"},
                   {"id": "zoning", "status": "missing", "reason": "sintetis"}],
        "audit": {"routeWays": len(ROAD_GRAPH),
                  "featureCounts": {"road": 5, "land-cover": 3, "building": 3}},
    }
    (geography / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    (geography / f"{sha}.json").write_bytes(payload + (b" " if tamper else b""))
    return geography, sha


# -- rekaman Overpass dan GeoJSON sintetis -------------------------------------------------------


def overpass_recording():
    """Dua jalan: satu bersambung ke simpul REV-C ref 5 (110.04,-7.0), satu jalan setapak (dikecualikan)."""
    return {"version": 0.6, "osm3s": {"timestamp_osm_base": "2026-12-10T00:00:00Z", "copyright": LABEL},
            "elements": [
                {"type": "node", "id": 9001, "lat": -7.0, "lon": 110.04},
                {"type": "node", "id": 9002, "lat": -7.0, "lon": 110.05},
                {"type": "node", "id": 9003, "lat": -7.0, "lon": 110.06},
                {"type": "way", "id": 7001, "nodes": [9001, 9002, 9003],
                 "tags": {"highway": "secondary", "oneway": "no", "maxspeed": "60"}},
                {"type": "way", "id": 7002, "nodes": [9002, 9003], "tags": {"highway": "footway"}},
                {"type": "way", "id": 7003, "nodes": [9003, 9999], "tags": {"highway": "residential"}}]}


def geojson_recording(*, versi="2026.1", tanggal="2026-11-30", kelas="tinggi"):
    document = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": "z1", "properties": {"KELAS": kelas},
         "geometry": {"type": "Polygon", "coordinates": _square(110.0, -7.0)}}]}
    if versi or tanggal:
        document["metadata"] = {k: v for k, v in (("versi", versi), ("tanggal", tanggal)) if v}
    return document
