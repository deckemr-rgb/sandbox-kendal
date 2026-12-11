"""Registri fasilitas: kandidat sumber menjadi FacilityAsset dan ServiceUnit v4 (KS-12, K01).

Alur ``build_registry``
-----------------------
1. Tiap ``Candidate`` (satu objek sumber) diklasifikasi ke (keluarga, subjenis) lewat ``catalog.classify``
   atau penetapan eksplisit ``Candidate.functions``. Tak terklasifikasi dihitung ``luar_katalog`` (per kategori),
   tidak dibuang diam-diam.
2. Tanpa koordinat: masuk ``tanpa_koordinat`` (tidak digeokode; skema mewajibkan >= 1 titik pintu).
3. Koordinat divalidasi ``Boundary.classify``. Di luar batas, di laut atau di penyangga: masuk ``dikeluarkan``
   dengan statusnya (dikeluarkan dari akses, bisa diperiksa). Kode desa yang tak ditemukan juga ``dikeluarkan``.
4. Konflasi (``conflate.group_items``): jenis sama + nama ternormalisasi sama + jarak <= ``conflation_distance_m``;
   ``building_ref`` sama = satu aset dengan banyak layanan.
5. Satu ``FacilityAsset`` per kelompok dan satu ``ServiceUnit`` per (keluarga, subjenis) di dalamnya. Semuanya
   divalidasi terhadap skema v4 (``kendal.contract_v4.validate``).

Aturan nilai kosong
-------------------
Kapasitas dan jadwal hanya berasal dari sumber. Tanpa itu: ``capacity = null`` dengan ``reason_codes``
memuat ``capacity_unknown`` (skema menolak ``null`` tanpa kode itu), ``schedule = null`` dengan
``schedule_unknown``. Status operasi bawaan ``tidak_diketahui``. Tidak ada angka karangan.

ID stabil
---------
``asset_id`` = ``fas-`` + 20 heksa pertama SHA-256 dari ``object_ref`` sumber utama (urutan:
``source_rank`` lalu ``object_ref``), bukan dari koordinat. Konflasi hanya menambah ``merged_from``. Agar
ID tidak berubah saat sumber yang lebih utama ditambahkan kemudian, ``prior_ids`` (``object_ref`` ke
``asset_id`` registri sebelumnya) dipakai lebih dahulu (nilai terkecil bila kelompok menggabungkan beberapa ID lama,
dan tiap ID hanya dipakai satu kelompok).

``merged_from`` tidak ada di skema FacilityAsset v4 (``additionalProperties: false``) sehingga disimpan pada
``RegistryEntry``, bukan pada kamus aset.
"""

from collections import Counter, defaultdict
from dataclasses import dataclass, field, replace
from hashlib import sha256
import json
import re

from kendal.contract_v4 import (admin_codes as _admin_codes, default as _default, defaults as _defaults,
                                schema_errors, validate)

from . import catalog
from .conflate import group_items, normalize_name
from .geo import DI_DALAM, Boundary, haversine_m

UNNAMED = "(tanpa nama)"
PRIVATE_NAME = "(praktik perorangan; nama tidak disimpan)"
CAPACITY_KEYS = ("kind", "value", "unit", "period", "effective_from", "effective_to")
_DECIMAL = re.compile(r"^-?(0|[1-9][0-9]*)(\.[0-9]+)?$")
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:/@-]*$")

SUPPORT_PARAMETER = "support_inventory_geocoded_share"


def support_rule():
    """Ambang naik ke support_level 1 dari defaults v4, lengkap dengan statusnya (bukan angka yang dikodekan keras).

    ``value`` None bila parameter berstatus missing_input: tidak ada ambang, tidak ada kenaikan level.
    """
    item = next(p for p in _defaults()["parameters"] if p["parameter_id"] == SUPPORT_PARAMETER)
    return {"parameter_id": SUPPORT_PARAMETER, "value": item["value"], "status": item["status"],
            "source": item.get("source")}


def _meets_support(valid, scanned):
    share = support_rule()["value"]
    return share is not None and scanned > 0 and valid / scanned >= share


_ATTRIBUTION_RULES = (
    ("odbl", "\u00a9 OpenStreetMap contributors (ODbL 1.0)"),
    ("overture", "Overture Maps Foundation dan penyedia pada kolom sources (lihat https://docs.overturemaps.org/attribution/)"),
    ("cdla", "Overture Maps Foundation dan penyedia pada kolom sources (lihat https://docs.overturemaps.org/attribution/)"),
)


def source_attribution(record):
    """Teks atribusi per sumber dari lisensinya; tanpa lisensi jelas: atribusi belum ditetapkan."""
    haystack = f"{record.get('license', '')} {record.get('publisher', '')}".lower()
    for needle, text in _ATTRIBUTION_RULES:
        if needle in haystack:
            return text
    publisher = record.get("publisher") or "penerbit tidak diketahui"
    return f"{publisher} (atribusi dan lisensi belum ditetapkan; diperlakukan referensi_saja)"


def license_review(records):
    """Lisensi basis data gabungan: hanya penanda bila bercampur. Tidak menyimpulkan akibat hukumnya."""
    licenses = sorted({r.get("license", "tidak_diketahui") for r in records})
    if len(licenses) <= 1:
        return {"status": "seragam", "licenses": licenses}
    return {"status": "perlu_ditinjau_pemilik", "licenses": licenses,
            "catatan": "Beberapa lisensi bercampur dalam satu basis data; akibat hukumnya belum ditinjau."}


EVIDENCE_ORDER = ("synthetic", "assumption", "draft_quote", "derived", "observation")

ALT_SOURCES = {
    "pendidikan": ("Dapodik/referensi satuan pendidikan Kemendikdasmen", "EMIS Kemenag untuk madrasah",
                   "permintaan resmi ke Dinas Pendidikan"),
    "kesehatan": ("registri fasilitas kesehatan Kemenkes", "daftar faskes BPJS Kesehatan",
                  "permintaan resmi ke Dinas Kesehatan"),
    "pasar_rakyat": ("data pasar Kemendag", "permintaan resmi ke Dinas Perdagangan", "Podes"),
    "pemerintahan": ("OpenStreetMap", "permintaan resmi ke Bagian Pemerintahan Setda"),
    "pelayanan_sosial": ("data tempat ibadah Kemenag (SIMAS/SIMBI)", "permintaan resmi ke Dinas Sosial"),
    "budaya": ("OpenStreetMap", "permintaan resmi ke dinas kebudayaan"),
    "olahraga": ("OpenStreetMap", "permintaan resmi ke dinas kepemudaan dan olahraga"),
    "keselamatan": ("OpenStreetMap", "permintaan resmi ke BPBD dan dinas pemadam"),
    "kebencanaan": ("daftar tempat evakuasi BPBD", "InaRISK BNPB"),
    "transportasi": ("OpenStreetMap", "permintaan resmi ke Dinas Perhubungan"),
    "utilitas": ("permintaan resmi ke PDAM dan Dinas Lingkungan Hidup",),
    "rth": ("OpenStreetMap", "permintaan resmi ke dinas lingkungan hidup atau PUPR"),
}


@dataclass(frozen=True)
class Candidate:
    """Satu objek sumber sebelum klasifikasi. Tidak memuat kolom pribadi (nama orang, NIK, alamat rumah)."""

    object_ref: str
    source_id: str
    name: str | None = None
    category: str | None = None
    lon: float | None = None
    lat: float | None = None
    source_rank: int = 9  # 0 daftar resmi, 1 OSM, 2 Overture dan lainnya
    admin_codes: tuple = ()
    building_ref: str | None = None
    functions: tuple = ()  # ((keluarga, subjenis), ...) penetapan eksplisit sumber
    capacity: dict | None = None
    schedule: tuple | None = None
    status: str = "tidak_diketahui"
    verified_at: str | None = None
    target_groups: tuple = ()
    observed_status: str = "asumsi"  # "teramati" hanya bila sumber membawa bukti pengamatan (verified_at)
    # Rincian per fungsi tambahan: {(keluarga, subjenis): {"capacity", "schedule", "status", "verified_at"}}.
    # Kapasitas, jadwal dan status di atas hanya berlaku untuk fungsi UTAMA (klasifikasi pertama): kapasitas
    # kursi sekolah tidak menjadi kapasitas tempat evakuasi.
    function_details: dict | None = None


@dataclass
class RegistryEntry:
    asset: dict
    services: list
    merged_from: list
    notes: dict = field(default_factory=dict)


@dataclass
class Registry:
    snapshot_id: str
    entries: list
    dikeluarkan: list
    tanpa_koordinat: list
    luar_katalog: dict
    duplikat_object_ref: list
    sources: dict
    conflation_distance_m: float
    boundary_source: str
    catalog_version: str = catalog.CATALOG_VERSION
    total_kandidat: int = 0

    # -- akses -----------------------------------------------------------------------------

    def assets(self):
        return [e.asset for e in self.entries]

    def services(self):
        return [s for e in self.entries for s in e.services]

    def entry(self, asset_id):
        for e in self.entries:
            if e.asset["asset_id"] == asset_id:
                return e
        raise KeyError(asset_id)

    # -- ringkasan -------------------------------------------------------------------------

    def counts(self):
        """Hitungan per (keluarga, subjenis): aset, kapasitas, jadwal, sumber; plus pemindaian dan alasan."""
        rows = {(s.family_id, s.subtype_id): _blank() for s in catalog.ALL_SUBTYPES}
        for entry in self.entries:
            for service in entry.services:
                row = rows[(service["family_id"], service["subtype"])]
                row["assets"] += 1
                row["capacity_known"] += service["capacity"] is not None
                row["schedule_known"] += service["schedule"] is not None
                row["status_known"] += service["status"] != "tidak_diketahui"
                row["sources"].update(service["source_ids"])
                row["reasons"].update(service["reason_codes"])
        for item in self.dikeluarkan:
            for kind in item["kinds"]:
                rows[tuple(kind)]["dikeluarkan"] += 1
        for item in self.tanpa_koordinat:
            for kind in item["kinds"]:
                rows[tuple(kind)]["tanpa_koordinat"] += 1
        return rows

    def to_dict(self):
        return {
            "snapshot_id": self.snapshot_id, "katalog_versi": self.catalog_version,
            "jarak_konflasi_m": self.conflation_distance_m, "batas": self.boundary_source,
            "total_kandidat": self.total_kandidat,
            "aset": [{"asset": e.asset, "services": e.services, "merged_from": e.merged_from, "catatan": e.notes}
                     for e in self.entries],
            "dikeluarkan": self.dikeluarkan, "tanpa_koordinat": self.tanpa_koordinat,
            "luar_katalog": dict(sorted(self.luar_katalog.items())),
            "duplikat_object_ref": self.duplikat_object_ref, "sumber": self.sources,
            "aturan_support_level": support_rule(),
            "atribusi_sumber": {sid: {"publisher": rec.get("publisher"), "license": rec.get("license"),
                                      "atribusi": source_attribution(rec)}
                                for sid, rec in sorted(self.sources.items())},
            "tinjauan_lisensi": license_review(self.sources[s] for s in sorted(
                {s for e in self.entries for s in e.asset["source_ids"]} & set(self.sources))),
        }

    def dump(self):
        return (json.dumps(self.to_dict(), sort_keys=True, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    # -- bentuk respons API v4 (dibekukan KS-00; dipakai KS-31) -----------------------------

    def catalog_response(self):
        counts = self.counts()
        families = []
        for family_id in catalog.FAMILY_ORDER:
            subs = [s.subtype_id for s in catalog.subtypes_of(family_id)]
            used = sorted({sid for sub in subs for sid in counts[(family_id, sub)]["sources"]})
            has = any(counts[(family_id, sub)]["assets"] for sub in subs)
            families.append({"family_id": family_id, "label": catalog.family_label(family_id).lower(),
                             "support_level": 1 if has and self._inventory_ok(family_id, counts) else 0,
                             "subtypes": subs, "source_ids": used})
        return {"families": families}

    def _inventory_ok(self, family_id, counts):
        scanned = sum(r["assets"] + r["dikeluarkan"] + r["tanpa_koordinat"]
                      for (fam, _), r in counts.items() if fam == family_id)
        valid = sum(r["assets"] for (fam, _), r in counts.items() if fam == family_id)
        return _meets_support(valid, scanned)

    def coverage_response(self, family_id=None):
        counts = self.counts()
        rows = []
        for sub in catalog.ALL_SUBTYPES:
            if family_id and sub.family_id != family_id:
                continue
            row = counts[(sub.family_id, sub.subtype_id)]
            rows.append(self._coverage_row(sub, row))
        return {"snapshot_id": self.snapshot_id, "rows": rows}

    def _coverage_row(self, sub, row):
        n = row["assets"]
        scanned = n + row["dikeluarkan"] + row["tanpa_koordinat"]
        empty = ["tidak_ada_objek_di_sumber_yang_dibaca"]
        part = ["sebagian_tanpa_koordinat_sah_atau_di_luar_batas"]
        missing = {"status": "belum_tersedia", "count": None, "reason_codes": ["sumber_belum_dikumpulkan"]}

        def column(known, reason):
            if n == 0:
                return {"status": "belum_tersedia", "count": None, "reason_codes": list(empty)}
            if known == 0:
                return {"status": "belum_tersedia", "count": 0, "reason_codes": [reason]}
            return {"status": "tersedia" if known == n else "sebagian", "count": known,
                    "reason_codes": [] if known == n else [reason]}

        if n == 0:
            inventory = coordinates = {"status": "belum_tersedia", "count": 0, "reason_codes": list(empty)}
        else:
            full = scanned == n
            inventory = {"status": "tersedia" if full else "sebagian", "count": n,
                         "reason_codes": [] if full else list(part)}
            coordinates = {"status": "tersedia" if full else "sebagian", "count": n,
                           "reason_codes": [] if full else list(part)}
        blockers = []
        if n:
            blockers.append("inventaris_tak_lengkap")
            if row["capacity_known"] == 0:
                blockers.append("kapasitas_belum_tersedia")
            if row["schedule_known"] == 0:
                blockers.append("jadwal_belum_tersedia")
            if row["status_known"] == 0:
                blockers.append("status_operasi_tidak_diketahui")
        else:
            blockers.append("inventaris_belum_tersedia")
        classes = {self.sources[s].get("evidence_class", "derived") for s in row["sources"] if s in self.sources}
        evidence = next((c for c in EVIDENCE_ORDER if c in classes), "observation")
        return {
            "family_id": sub.family_id, "subtype": sub.subtype_id, "inventory": inventory,
            "coordinates": dict(coordinates),
            "capacity": column(row["capacity_known"], "capacity_unknown"),
            "schedule": column(row["schedule_known"], "schedule_unknown"),
            "usage": dict(missing), "network": dict(missing), "hazard": dict(missing), "cost": dict(missing),
            "support_level": 1 if n and _meets_support(n, scanned) else 0,
            "evidence_class": evidence, "blockers": blockers,
            "alt_sources": list(ALT_SOURCES[sub.family_id]), "source_ids": sorted(row["sources"]),
        }

    def facilities_response(self, family_id=None, subtype=None, admin_code=None):
        items = []
        for e in self.entries:
            kinds = e.services
            if family_id and not any(s["family_id"] == family_id for s in kinds):
                continue
            if subtype and not any(s["subtype"] == subtype for s in kinds):
                continue
            if admin_code and not e.asset["admin_code"].startswith(admin_code):
                continue
            items.append(e.asset)
        return {"items": items, "total": len(items)}

    def facility_detail(self, asset_id, *, with_attribution=False):
        """Respons FacilityDetail v4. Skema API membekukan empat kunci per sumber; ``with_attribution=True``
        menambah penerbit, atribusi dan tinjauan lisensi (di luar skema API, untuk keluaran terbitan/UI)."""
        e = self.entry(asset_id)
        used = sorted({s for svc in e.services for s in svc["source_ids"]} | set(e.asset["source_ids"]))
        sources = [{k: self.sources[s][k] for k in ("source_id", "title", "accessed_date", "license")} for s in used]
        out = {"asset": e.asset, "services": e.services, "sources": sources}
        if with_attribution:
            records = [self.sources[s] for s in used]
            out["sources"] = [{**row, "publisher": rec.get("publisher"), "attribution": source_attribution(rec)}
                              for row, rec in zip(sources, records)]
            out["license_review"] = license_review(records)
        return out


def _blank():
    return {"assets": 0, "capacity_known": 0, "schedule_known": 0, "status_known": 0, "dikeluarkan": 0,
            "tanpa_koordinat": 0, "sources": Counter(), "reasons": Counter()}


# -- pembangunan ---------------------------------------------------------------------------

@dataclass
class _Work:
    candidate: Candidate
    classifications: list
    code: str | None = None
    redacted: bool = False

    @property
    def kind(self):
        first = self.classifications[0]
        return (first.family_id, first.subtype_id)

    name = property(lambda self: self.candidate.name)
    lon = property(lambda self: self.candidate.lon)
    lat = property(lambda self: self.candidate.lat)
    building_ref = property(lambda self: self.candidate.building_ref)


def _classify(candidate):
    kinds = []
    found = catalog.classify(candidate.category, candidate.name)
    if found is not None:
        kinds.append(found)
    for family_id, subtype_id in candidate.functions:
        extra = catalog.explicit(family_id, subtype_id)
        if all((k.family_id, k.subtype_id) != (extra.family_id, extra.subtype_id) for k in kinds):
            kinds.append(extra)
    return kinds


def _hash_id(object_ref):
    return "fas-" + sha256(object_ref.encode("utf-8")).hexdigest()[:20]


def _valid_capacity(capacity):
    """Kapasitas lengkap dan sah menurut skema, atau ``None`` (tidak pernah dilengkapi dengan tebakan)."""
    if not capacity:
        return None
    if set(capacity) != set(CAPACITY_KEYS):
        return None
    candidate = {k: capacity[k] for k in CAPACITY_KEYS}
    candidate["value"] = str(candidate["value"]) if candidate["value"] is not None else None
    if schema_errors("Capacity", candidate) or candidate["value"].startswith("-"):
        return None
    return candidate


def _valid_schedule(schedule):
    if schedule is None:
        return None
    rows = [dict(r) for r in schedule]
    if not rows or any(schema_errors("Schedule", r) for r in rows):
        return None
    return rows


def build_registry(candidates, *, snapshot_id, sources, boundary=None, distance_m=None, prior_ids=None,
                   admin_codes=None):
    """Bangun ``Registry`` dari ``Candidate``.

    ``sources``: pemetaan ``source_id`` ke kamus (minimal ``source_id``, ``title``, ``accessed_date``,
    ``license``; opsional ``evidence_class``). ``boundary`` bawaan ``Boundary.load_default()``.
    ``distance_m`` bawaan ``defaults.json`` (``conflation_distance_m``); ``missing_input`` melempar ``ValueError``.
    """
    if not _ID.match(snapshot_id or ""):
        raise ValueError("snapshot_id tidak sah")
    if distance_m is None:
        distance_m = _default("conflation_distance_m")
    if distance_m is None:
        raise ValueError("conflation_distance_m berstatus missing_input")
    boundary = boundary or Boundary.load_default()
    valid_codes = _admin_codes() if admin_codes is None else frozenset(admin_codes)
    prior_ids = dict(prior_ids or {})
    candidates = sorted(candidates, key=lambda c: (c.source_rank, c.object_ref))
    for candidate in candidates:
        if candidate.source_id not in sources:
            raise ValueError(f"Sumber tidak terdaftar untuk {candidate.object_ref}: {candidate.source_id}")

    seen, duplicates = set(), []
    luar_katalog = Counter()
    dikeluarkan, tanpa_koordinat, work = [], [], []
    for c in candidates:
        if c.object_ref in seen:
            duplicates.append({"object_ref": c.object_ref, "source_id": c.source_id})
            continue
        seen.add(c.object_ref)
        kinds = _classify(c)
        if not kinds:
            luar_katalog[c.category or "(tanpa kategori)"] += 1
            continue
        redacted = any(catalog.is_personal_practice(c.name, k.subtype_id, health=k.family_id == "kesehatan")
                       for k in kinds)
        if redacted:
            c = replace(c, name=None)
        base = {"object_ref": c.object_ref, "source_id": c.source_id, "name": c.name, "category": c.category,
                "kinds": [[k.family_id, k.subtype_id] for k in kinds]}
        if c.lon is None or c.lat is None:
            tanpa_koordinat.append({**base, "reason_codes": ["koordinat_tidak_tersedia"]})
            continue
        geo = boundary.classify(c.lon, c.lat)
        if geo.status != DI_DALAM:
            dikeluarkan.append({**base, "lon": c.lon, "lat": c.lat, "geo_status": geo.status,
                                "reason_codes": [geo.detail or geo.status], "dikeluarkan_dari_akses": True})
            continue
        given = sorted({code for code in c.admin_codes if code in valid_codes})
        if given:
            code = geo.admin_code if geo.admin_code in given else given[0]
        else:
            code = geo.admin_code if geo.admin_code in valid_codes else None
        if code is None:
            dikeluarkan.append({**base, "lon": c.lon, "lat": c.lat, "geo_status": geo.status,
                                "reason_codes": ["admin_code_tidak_ditemukan"], "dikeluarkan_dari_akses": True})
            continue
        work.append(_Work(c, kinds, code, redacted))

    groups = group_items(work, distance_m=distance_m)
    entries, used_ids = [], set()
    for indices in groups:
        entries.append(_build_entry([work[i] for i in indices], snapshot_id, sources, prior_ids, used_ids,
                                    distance_m))
    entries.sort(key=lambda e: e.asset["asset_id"])
    return Registry(
        snapshot_id=snapshot_id, entries=entries,
        dikeluarkan=sorted(dikeluarkan, key=lambda d: d["object_ref"]),
        tanpa_koordinat=sorted(tanpa_koordinat, key=lambda d: d["object_ref"]),
        luar_katalog=dict(luar_katalog), duplikat_object_ref=duplicates,
        sources={k: dict(v) for k, v in sorted(sources.items())},
        conflation_distance_m=distance_m, boundary_source=getattr(boundary, "source", ""),
        total_kandidat=len(candidates))


def _build_entry(members, snapshot_id, sources, prior_ids, used_ids, distance_m):
    primary = members[0]  # sudah terurut (source_rank, object_ref)
    refs = [m.candidate.object_ref for m in members]
    olds = sorted(prior_ids[r] for r in refs if r in prior_ids and prior_ids[r] not in used_ids)
    asset_id = olds[0] if olds else _hash_id(primary.candidate.object_ref)
    if asset_id in used_ids:
        asset_id = _hash_id(primary.candidate.object_ref)
    used_ids.add(asset_id)

    named = [m.candidate for m in members if (m.candidate.name or "").strip()]
    redacted = any(m.redacted for m in members)
    name = named[0].name.strip() if named else (PRIVATE_NAME if redacted else UNNAMED)
    source_ids = [primary.candidate.source_id]
    source_ids += sorted({m.candidate.source_id for m in members} - {primary.candidate.source_id})
    conflicts = []
    by_name = defaultdict(set)
    for c in named:
        by_name[c.name.strip()].add(c.source_id)
    if len(by_name) > 1:
        involved = sorted({s for ids in by_name.values() for s in ids})
        if len(involved) >= 2:
            conflicts.append({"attribute": "name", "values": sorted(by_name), "source_ids": involved})
    asset = {
        "asset_id": asset_id, "snapshot_id": snapshot_id, "name": name,
        "entrance_points": [{"lon": primary.candidate.lon, "lat": primary.candidate.lat, "geocode_confidence": None}],
        "admin_code": primary.code, "observed_status": primary.candidate.observed_status,
        "geo_status": DI_DALAM, "source_ids": source_ids,
    }
    if primary.candidate.building_ref:
        asset["building_id"] = primary.candidate.building_ref
    contributions = defaultdict(list)
    for m in members:
        for position, cls in enumerate(m.classifications):
            contributions[(cls.family_id, cls.subtype_id)].append((m.candidate, cls, position == 0))
    services = []
    for (family_id, subtype_id), items in sorted(contributions.items()):
        service, conflict = _service(asset_id, family_id, subtype_id, items)
        if conflict:
            conflicts.append(conflict)
        services.append(service)
    if conflicts:
        asset["conflicts"] = conflicts
    errors = schema_errors("FacilityAsset", asset)
    if errors:
        raise ValueError(f"FacilityAsset {asset_id} tidak sah: {errors}")
    for service in services:
        if redacted and service["family_id"] == "kesehatan":
            service["reason_codes"] = sorted(set(service["reason_codes"]) | {"nama_perorangan_dihapus"})
        validate("ServiceUnit", service)
    merged = []
    for m in members:
        c = m.candidate
        merged.append({
            "object_ref": c.object_ref, "source_id": c.source_id, "name": c.name, "category": c.category,
            "lon": c.lon, "lat": c.lat,
            "jarak_dari_utama_m": round(haversine_m(primary.lon, primary.lat, c.lon, c.lat), 1),
            "dasar": "utama" if m is primary else (
                "building_ref" if c.building_ref and c.building_ref == primary.candidate.building_ref
                else "konflasi_jenis_nama_jarak"),
        })
    notes = {"nama_perorangan_dihapus": redacted, "nama_kosong": not named and not redacted, "nama_ternormalisasi": normalize_name(name) if named else "",
             "jarak_konflasi_m": distance_m}
    return RegistryEntry(asset, services, merged, notes)


def _service(asset_id, family_id, subtype_id, items):
    items = sorted(items, key=lambda item: (item[0].source_rank, item[0].object_ref))
    sub = catalog.SUBTYPES[(family_id, subtype_id)]
    capacity, schedule, status, verified = None, None, "tidak_diketahui", None
    reasons, groups = [], list(sub.target_groups)
    capacity_values = {}
    for cand, cls, primary in items:
        reasons.extend(cls.reason_codes)
        if primary:
            detail = {"capacity": cand.capacity, "schedule": cand.schedule, "status": cand.status,
                      "verified_at": cand.verified_at}
            groups.extend(g for g in cand.target_groups if g not in groups)
        else:
            detail = (cand.function_details or {}).get((family_id, subtype_id), {})
        cap = _valid_capacity(detail.get("capacity"))
        if cap:
            capacity_values.setdefault(cap["value"] + "|" + cap["unit"], set()).add(cand.source_id)
            capacity = capacity or cap
        elif detail.get("capacity"):
            reasons.append("kapasitas_sumber_tidak_lengkap")
        schedule = schedule or _valid_schedule(detail.get("schedule"))
        if status == "tidak_diketahui" and detail.get("status") in ("aktif", "tutup_sementara", "tidak_beroperasi"):
            status = detail["status"]
        stamp = detail.get("verified_at")
        if stamp and (verified is None or stamp > verified):
            verified = stamp
    conflict = None
    if len(capacity_values) > 1:
        involved = sorted({s for ids in capacity_values.values() for s in ids})
        if len(involved) >= 2:
            conflict = {"attribute": f"capacity:{subtype_id}", "values": sorted(capacity_values),
                        "source_ids": involved}
    if capacity is None:
        reasons.append("capacity_unknown")
    if schedule is None:
        reasons.append("schedule_unknown")
    if status == "tidak_diketahui":
        reasons.append("status_operasi_tidak_diketahui")
    service = {
        "service_id": f"{asset_id}.{family_id}.{subtype_id}", "asset_id": asset_id, "family_id": family_id,
        "subtype": subtype_id, "capacity": capacity, "schedule": schedule, "target_groups": groups,
        "verified_at": verified, "status": status, "reason_codes": sorted(set(reasons)),
        "source_ids": sorted({c.source_id for c, _, _ in items}),
    }
    return service, conflict
