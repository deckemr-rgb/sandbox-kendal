"""Pembantu tes registri fasilitas KS-12 (tanpa tes). Data buatan agen berlabel sintetis."""

from shapely.geometry import box

from kendal.facility import Boundary, Candidate

# Dua desa sintetis (kode asli dari indeks 286 desa) membentuk satu kabupaten kotak.
A, B = "33.24.01.2001", "33.24.01.2002"
LON0, LAT0 = 110.00, -7.10  # sudut barat daya desa A


def boundary(buffer_m=0.0, sea=None):
    villages = [(A, box(110.00, -7.10, 110.10, -7.00)), (B, box(110.10, -7.10, 110.20, -7.00))]
    return Boundary.from_villages(villages, county=box(110.00, -7.10, 110.20, -7.00), buffer_m=buffer_m, sea=sea,
                                  source="sintetis: dua kotak")


SOURCES = {
    "src-resmi": {"source_id": "src-resmi", "title": "Daftar resmi sintetis", "accessed_date": "2026-12-11",
                  "license": "sintetis", "publisher": "Penerbit sintetis", "evidence_class": "synthetic"},
    "src-osm": {"source_id": "src-osm", "title": "OSM sintetis", "accessed_date": "2026-12-11",
                "license": "ODbL 1.0", "publisher": "OpenStreetMap / Geofabrik", "evidence_class": "derived"},
    "src-ov": {"source_id": "src-ov", "title": "Overture sintetis", "accessed_date": "2026-12-11",
               "license": "CDLA-Permissive-2.0", "publisher": "Overture Maps Foundation", "evidence_class": "derived"},
}


def cand(ref, name, category, lon=110.05, lat=-7.05, source="src-ov", rank=2, **kw):
    return Candidate(object_ref=ref, source_id=source, name=name, category=category, lon=lon, lat=lat,
                     source_rank=rank, **kw)


def capacity(value="240", kind="kursi", unit="kursi", period="tahun_ajaran", start="2026-07-01"):
    return {"kind": kind, "value": value, "unit": unit, "period": period, "effective_from": start,
            "effective_to": None}


def offset_lat(meters, lat=-7.05):
    """Selisih lintang (derajat) untuk jarak lurus ``meters`` (tanpa tebakan: diukur dengan haversine di tes)."""
    return meters / 111_195.0
