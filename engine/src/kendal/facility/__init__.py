"""Registri fasilitas dan katalog 12 keluarga (KS-12, K01).

Isi paket: ``catalog`` (12 keluarga, subjenis, klasifikasi), ``geo`` (validasi titik di batas Kendal),
``conflate`` (konflasi duplikat) dan ``registry`` (``Candidate`` menjadi ``FacilityAsset``/``ServiceUnit``
v4, ringkasan, bentuk respons API). Kolektor yang mengisi ``Candidate`` ada di
``kendal.data.collectors.fasilitas``.

``run(context)`` mengikuti tanda tangan stub KS-00: ``context`` boleh berisi ``registry`` (objek
``Registry``) atau ``candidates`` dan ``sources`` (untuk dibangun). Tanpa keduanya hasilnya ``missing_input``
dengan alasan ``registri_belum_dibangun``, bukan angka.
"""

from kendal.contract import module_result

from .catalog import (
    CATALOG_STATUS, CATALOG_VERSION, FAMILIES, FAMILY_ORDER, SUBTYPES, Classification, catalog_summary,
    classify, subtypes_of,
)
from .conflate import group_items, normalize_name
from .geo import Boundary, GeoResult, haversine_m
from .registry import Candidate, Registry, RegistryEntry, build_registry

__all__ = [
    "Boundary", "CATALOG_STATUS", "CATALOG_VERSION", "Candidate", "Classification", "FAMILIES",
    "FAMILY_ORDER", "GeoResult", "Registry", "RegistryEntry", "SUBTYPES", "build_registry",
    "catalog_summary", "classify", "group_items", "haversine_m", "normalize_name", "run", "subtypes_of",
]


def run(context=None):
    """Ringkasan inventaris dari ``context['registry']`` atau dari kandidat yang diberikan."""
    context = context or {}
    registry = context.get("registry")
    if registry is None and context.get("candidates") is not None:
        registry = build_registry(
            context["candidates"], snapshot_id=context.get("snapshot_id", "fasilitas-context"),
            sources=context.get("sources", {}), boundary=context.get("boundary"),
            distance_m=context.get("distance_m"))
    if registry is None:
        return module_result((), {"status": "missing_input", "reason_codes": ["registri_belum_dibangun"],
                                  "entry": "kendal.facility.run"}, ())
    counts = registry.counts()
    return module_result((), {
        "status": "computed", "reason_codes": [], "snapshot_id": registry.snapshot_id,
        "aset": len(registry.entries), "layanan": len(registry.services()),
        "dikeluarkan": len(registry.dikeluarkan), "tanpa_koordinat": len(registry.tanpa_koordinat),
        "luar_katalog": sum(registry.luar_katalog.values()),
        "per_subjenis": {f"{fam}/{sub}": row["assets"] for (fam, sub), row in sorted(counts.items())},
    }, ())
