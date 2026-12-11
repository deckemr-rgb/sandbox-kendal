"""Kolektor fasilitas Sandbox Kendal v2 (KS-12). Kelompok manifes: ``fasilitas``.

Lihat ``revc`` (POI utama dari indeks REV-C lokal), ``resmi`` (Kemdikbud, Kemenag, Kemenkes, BPJS, pasar),
``osm`` (Overpass) dan ``runner`` (penggabung satu manifes dan pembangun inventaris).
"""

from .common import GROUP, KIND, candidate_from_values, scan_value
from .osm import OverpassCollector, parse_opening_hours
from .resmi import (
    BpjsCollector, KemdikbudCollector, KemenagCollector, KemenkesCollector, OFFICIAL_COLLECTORS, PasarCollector,
)
from .revc import RevcCollector, revc_upstream_sources
from .runner import (
    FasilitasCollector, Inventory, default_members, inventory_table, render_markdown, run_inventory,
    snapshot_id_for, write_snapshot,
)

__all__ = [
    "BpjsCollector", "FasilitasCollector", "GROUP", "Inventory", "KIND", "KemdikbudCollector", "KemenagCollector",
    "KemenkesCollector", "OFFICIAL_COLLECTORS", "OverpassCollector", "PasarCollector", "RevcCollector",
    "candidate_from_values", "default_members", "inventory_table", "parse_opening_hours", "revc_upstream_sources",
    "render_markdown", "run_inventory", "scan_value", "snapshot_id_for", "write_snapshot",
]
